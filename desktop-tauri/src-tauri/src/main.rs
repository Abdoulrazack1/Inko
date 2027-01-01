// ============================================================
// Inko — application de bureau (Tauri v2 + WebView2)
// ------------------------------------------------------------
// Remplace Electron : ~10× plus léger (WebView2 natif de Windows,
// pas de Chromium embarqué). Le backend Node (Express + extensions)
// est lancé en sidecar ; la fenêtre affiche d'abord un écran de
// démarrage local qui bascule sur l'app dès que /api/health répond.
// ============================================================
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod fenetres;
mod menu;
mod portable;

use tauri::{Emitter, Manager};
use tauri::tray::TrayIconBuilder;
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_shell::ShellExt;
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use std::io::Write;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
// Audit DESK-03 : cet import était inconditionnel et faisait échouer la
// compilation hors Windows dès la première ligne — le projet ne pouvait même
// pas être *bâti* pour macOS ou Linux. Il n'est utilisé que par
// `creation_flags` (CREATE_NO_WINDOW), qui n'a de sens que sur Windows.
#[cfg(windows)]
use std::os::windows::process::CommandExt;

const PORT: u16 = 8088;

fn log(msg: &str) {
    // Audit DESK-03 : la variable TEMP et le séparateur `\` sont propres à
    // Windows — ailleurs c'est TMPDIR, donc le journal ne s'écrivait nulle part
    // et le diagnostic de démarrage (le seul qu'on ait) disparaissait en
    // silence. `temp_dir()` + `join` valent sur les trois plateformes.
    let path = std::env::temp_dir().join("inko-tauri.log");
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(f, "{msg}");
    }
}

// Commandes exposees a l'interface : l'option vit dans les Parametres, pas
// dans un menu cache — c'est un reglage de l'app, pas une manipulation systeme.
#[tauri::command]
fn autostart_actif(app: tauri::AppHandle) -> Result<bool, String> {
    // PLT-09 : une clé retirée ne peut pas démarrer avec Windows. L'interface range l'option.
    if portable::donnees().is_some() { return Err("version portable".into()); }
    Ok(app.autolaunch().is_enabled().unwrap_or(false))
}

#[tauri::command]
fn definir_autostart(app: tauri::AppHandle, actif: bool) -> Result<bool, String> {
    if portable::donnees().is_some() { return Err("version portable".into()); }
    let m = app.autolaunch();
    let r = if actif { m.enable() } else { m.disable() };
    r.map_err(|e| e.to_string())?;
    let obtenu = m.is_enabled().unwrap_or(actif);
    menu::cocher_demarrage(&app, obtenu);
    Ok(obtenu)
}

// DSK-12 : un secret propre à CE lancement. Le sidecar le reçoit par son
// environnement ; l'écran de démarrage le demande ici et n'ouvre la fenêtre
// que si le serveur qui répond sur 127.0.0.1:8088 le connaît. Sans lui,
// n'importe quel programme installé sur ce port (ou une ancienne instance)
// recevait la fenêtre et ses droits.
// Pas de dépendance ajoutée : les RandomState de std sont graines par l'OS.
fn jeton_aleatoire() -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    let mut sortie = String::new();
    for i in 0..4u64 {
        let mut h = RandomState::new().build_hasher();
        h.write_u64(i);
        h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
        h.write_u32(std::process::id());
        sortie.push_str(&format!("{:016x}", h.finish()));
    }
    sortie
}
struct JetonLancement(String);

// DAT-06 : « Quitter Inko » tue le sidecar (TerminateProcess sous Windows) :
// aucun code Node ne tourne à ce moment-là. On demande donc d'abord au
// serveur la sauvegarde du jour (il ne la fait que si elle manque), et on
// attend sa réponse, 30 s au plus. Requête HTTP écrite à la main sur
// std::net : pas de dépendance ajoutée pour un seul appel local.
fn sauvegarder_avant_fermeture(jeton: &str) {
    use std::io::Read;
    use std::net::{SocketAddr, TcpStream};
    let adresse = SocketAddr::from(([127, 0, 0, 1], PORT));
    let mut flux = match TcpStream::connect_timeout(&adresse, Duration::from_secs(2)) {
        Ok(f) => f,
        Err(e) => { log(&format!("[inko] sauvegarde avant fermeture : serveur injoignable ({e})")); return; }
    };
    let _ = flux.set_read_timeout(Some(Duration::from_secs(30)));
    let _ = flux.set_write_timeout(Some(Duration::from_secs(5)));
    let requete = format!(
        "POST /api/app/avant-fermeture HTTP/1.1\r\nHost: 127.0.0.1:{PORT}\r\nX-Inko-Lancement: {jeton}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
    );
    if let Err(e) = flux.write_all(requete.as_bytes()) {
        log(&format!("[inko] sauvegarde avant fermeture : envoi impossible ({e})"));
        return;
    }
    let mut reponse = String::new();
    let _ = flux.read_to_string(&mut reponse);
    let statut = reponse.lines().next().unwrap_or("(pas de réponse)");
    let corps = reponse.split("\r\n\r\n").nth(1).unwrap_or("");
    log(&format!("[inko] sauvegarde avant fermeture : {statut} {corps}"));
}

#[tauri::command]
fn jeton_lancement(etat: tauri::State<JetonLancement>) -> String {
    etat.0.clone()
}

/// SRC-07 : ouvrir le site d'une source dans une fenêtre à part, pour que la
/// personne passe elle-même la vérification qu'il demande (anti-robots).
///
/// La fenêtre n'a AUCUN accès à l'app : les capacités (`capabilities/`) ne
/// visent que la fenêtre « main », et seul le http(s) est accepté. Une
/// fenêtre par site : rouvrir le même site la remet au premier plan.
/// Asynchrone : créer une fenêtre depuis une commande synchrone bloque sous
/// Windows.
#[tauri::command]
async fn ouvrir_site(app: tauri::AppHandle, adresse: String) -> Result<(), String> {
    let url = tauri::Url::parse(&adresse).map_err(|_| "Adresse invalide".to_string())?;
    if url.scheme() != "https" && url.scheme() != "http" {
        return Err("Adresse invalide".into());
    }
    let hote = url.host_str().unwrap_or("site").to_string();
    let etiquette: String = format!("site-{hote}")
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '-' })
        .collect();
    if let Some(w) = app.get_webview_window(&etiquette) {
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(());
    }
    tauri::WebviewWindowBuilder::new(&app, etiquette, tauri::WebviewUrl::External(url))
        .title(format!("{hote} — vérification"))
        .inner_size(1000.0, 760.0)
        // Sans les mêmes arguments que la fenêtre principale, WebView2 refuse.
        .additional_browser_args(&fenetres::arguments_navigateur(&app))
        .build()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

// ── PLT-06 / PLT-07 : ouvrir un fichier ou un lien inko:// ──
// Windows lance Inko avec le chemin du fichier (double-clic sur un CBZ ou un
// EPUB associé) ou avec le lien (inko://…, enregistré par l'installeur) en
// argument. Si Inko tourne déjà, c'est le second lancement qui les reçoit et
// le greffon single-instance qui nous les passe. Glisser un fichier sur la
// fenêtre les donne aussi. Tout part dans une file que la page vide
// (`ouvertures_en_attente`) : la page n'est peut-être pas encore chargée.
//
// La page ne lit un fichier que si son chemin est passé par cette file :
// `lire_fichier` refuse tout autre chemin. Une page compromise ne peut donc
// pas s'en servir pour lire le disque.
#[derive(Default)]
struct Ouvertures {
    file: std::sync::Mutex<Vec<(String, String)>>,
    permis: std::sync::Mutex<std::collections::HashSet<std::path::PathBuf>>,
}

// Les mêmes que la page Importer (import.js, LISIBLE) : un test les compare.
const EXTENSIONS_OUVRABLES: [&str; 20] = ["epub", "pdf", "cbz", "zip", "cbr", "cb7", "cbt", "mobi", "azw", "azw3", "prc", "fb2", "fbz", "txt", "md", "markdown", "docx", "m4b", "m4a", "mp3"];
const TAILLE_MAX_FICHIER: u64 = 1024 * 1024 * 1024;   // 1 Go : au-delà, on passe par Importer

/// Trie les arguments reçus : liens inko://, fichiers lisibles. Le reste
/// (options, chemins inconnus) est ignoré. S'il n'y avait qu'un fichier que Inko
/// ne sait pas lire, la page le dit (« refus ») au lieu de ne rien faire.
fn ouvertures_de<I: IntoIterator<Item = String>>(args: I) -> Vec<(String, String)> {
    let mut sortie = Vec::new();
    let mut refus = None;
    for a in args {
        if a.len() <= 2048 && a.to_ascii_lowercase().starts_with("inko:") {
            sortie.push(("lien".to_string(), a));
            continue;
        }
        // Linux et macOS donnent une adresse « file:// » plutôt qu'un chemin (PLT-04).
        let adresse = a.starts_with("file://").then(|| tauri::Url::parse(&a).ok().and_then(|u| u.to_file_path().ok())).flatten();
        let p = adresse.as_deref().unwrap_or(std::path::Path::new(&a));
        let ext = p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
        if EXTENSIONS_OUVRABLES.contains(&ext.as_str()) && p.is_file() {
            if let Ok(c) = std::fs::canonicalize(p) {
                sortie.push(("fichier".to_string(), c.to_string_lossy().to_string()));
            }
        } else if refus.is_none() && p.exists() {
            refus = p.file_name().map(|n| ("refus".to_string(), n.to_string_lossy().to_string()));
        }
    }
    if sortie.is_empty() { sortie.extend(refus); }
    sortie
}

fn recevoir_ouvertures(app: &tauri::AppHandle, liste: Vec<(String, String)>) {
    if liste.is_empty() { return; }
    if let Some(o) = app.try_state::<Ouvertures>() {
        if let Ok(mut f) = o.file.lock() { f.extend(liste); }
    }
    fenetres::montrer(app, fenetres::PRINCIPALE);
    let _ = app.emit_to("main", "inko-ouverture", ());
}

#[tauri::command]
/// [genre, valeur, nom] : « fichier » ou « lien », le chemin ou le lien, le nom du fichier.
fn ouvertures_en_attente(etat: tauri::State<Ouvertures>) -> Vec<(String, String, String)> {
    let liste: Vec<(String, String)> = etat.file.lock().map(|mut f| f.drain(..).collect()).unwrap_or_default();
    let mut permis = etat.permis.lock().ok();
    liste.into_iter().map(|(genre, valeur)| {
        let mut nom = String::new();
        if genre == "fichier" {
            let p = std::path::PathBuf::from(&valeur);
            nom = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            if let Some(ref mut s) = permis { s.insert(p); }
        }
        (genre, valeur, nom)
    }).collect()
}

#[tauri::command]
fn lire_fichier(etat: tauri::State<Ouvertures>, chemin: String) -> Result<tauri::ipc::Response, String> {
    let p = std::path::PathBuf::from(&chemin);
    let permis = etat.permis.lock().map(|s| s.contains(&p)).unwrap_or(false);
    if !permis { return Err("Fichier non autorisé".into()); }
    let taille = std::fs::metadata(&p).map_err(|e| e.to_string())?.len();
    if taille > TAILLE_MAX_FICHIER { return Err("Fichier trop volumineux pour une ouverture directe".into()); }
    std::fs::read(&p).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

/// Ce que l'interface donne à annoncer : un titre, un texte, et le lien inko://
/// de la page à ouvrir au clic. Un lien d'une autre sorte est ignoré : le clic
/// montre alors simplement Inko.
fn lien_annonce(lien: Option<String>) -> Vec<(String, String)> {
    ouvertures_de(lien).into_iter().filter(|(genre, _)| genre == "lien").collect()
}

// MBW-09 : cliquer une notification Windows ouvre la série. Le clic passe par
// la même file qu'un lien inko:// : la page vérifie où il mène.
#[tauri::command]
fn annoncer(app: tauri::AppHandle, titre: String, texte: String, lien: Option<String>) -> Result<(), String> {
    let liste = lien_annonce(lien);
    #[cfg(windows)]
    {
        use tauri_winrt_notification::Toast;
        // Lancée depuis target/, l'app n'a pas de raccourci à son nom : Windows
        // refuserait d'afficher sous son identifiant.
        let id = if tauri::is_dev() { Toast::POWERSHELL_APP_ID.to_string() } else { app.config().identifier.clone() };
        let au_clic = app.clone();
        Toast::new(&id).title(&titre).text1(&texte)
            .on_activated(move |_| {
                fenetres::montrer(&au_clic, fenetres::PRINCIPALE);
                recevoir_ouvertures(&au_clic, liste.clone());
                Ok(())
            })
            .show().map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        use tauri_plugin_notification::NotificationExt;
        let _ = liste;
        app.notification().builder().title(titre).body(texte).show().map_err(|e| e.to_string())
    }
}

/// Le serveur Node que l'app a lancé, et l'ordre de ne plus le relancer.
#[derive(Default)]
struct Serveur {
    enfant: std::sync::Mutex<Option<CommandChild>>,
    arret: AtomicBool,
}
const RELANCES_MAX: u32 = 8;

/// Attente avant la relance n° `essais` (1, 2, 4… 30 s au plus), ou rien s'il faut renoncer.
fn attente_relance(essais: u32) -> Option<Duration> {
    if essais > RELANCES_MAX { return None; }
    Some(Duration::from_secs(1u64 << essais.saturating_sub(1).min(5)).min(Duration::from_secs(30)))
}

/// Quelqu'un écoute-t-il déjà sur ce port ? On s'y connecte au lieu de le prendre :
/// un essai de prise aurait gêné le serveur qu'on s'apprête à lancer.
fn port_pris(port: u16) -> bool {
    std::net::TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(400)).is_ok()
}

/// Lance le serveur Node (sidecar) avec l'environnement de l'app.
///
/// PLT-17 : s'il s'arrête sans qu'on l'ait demandé, il est relancé. L'app restait
/// ouverte sur un serveur mort, et il fallait la quitter par l'icône.
fn lancer_serveur(app: &tauri::AppHandle, essais: u32) {
    let Ok(resources) = app.path().resource_dir() else { log("[inko] dossier des ressources introuvable"); return };
    // resource_dir() renvoie un chemin « extended-length » (\\?\C:\…) que
    // node ne sait PAS résoudre (EISDIR sur « C: ») → on retire le préfixe.
    let strip = |p: std::path::PathBuf| {
        let s = p.to_string_lossy().to_string();
        s.strip_prefix(r"\\?\").map(|x| x.to_string()).unwrap_or(s)
    };
    let server_js = strip(resources.join("resources").join("server").join("server.js"));
    let frontend = strip(resources.join("resources").join("frontend"));
    log(&format!("[inko] server.js={server_js}"));

    // Le paquet Linux pose ce programme dans /usr/bin, où « node » est déjà pris.
    let node = if cfg!(target_os = "linux") { "inko-node" } else { "node" };
    let sidecar = match app.shell().sidecar(node) {
        Ok(c) => c,
        Err(e) => { log(&format!("[inko] sidecar() error: {e}")); return; }
    };
    let var = |nom: &str, defaut: &str| std::env::var(nom).unwrap_or_else(|_| defaut.into());
    let sidecar = sidecar
        .args([server_js])
        .env("APP_VERSION", env!("CARGO_PKG_VERSION"))
        .env("INKO_LANCEMENT", app.state::<JetonLancement>().0.clone())
        .env("PORT", PORT.to_string())
        .env("LOCAL_MODE", "1")
        .env("FRONTEND_DIR", frontend)
        .env("DB_HOST", var("DB_HOST", "127.0.0.1"))
        .env("DB_PORT", var("DB_PORT", "3306"))
        .env("DB_USER", var("DB_USER", "root"))
        .env("DB_PASSWORD", var("DB_PASSWORD", ""))
        .env("DB_NAME", var("DB_NAME", "inko"));

    let (mut rx, enfant) = match sidecar.spawn() {
        Ok(r) => r,
        Err(e) => { log(&format!("[inko] spawn error: {e}")); return; }
    };
    log("[inko] sidecar spawned OK");
    let serveur = app.state::<Serveur>();
    if let Ok(mut place) = serveur.enfant.lock() {
        // « Quitter » a pu passer pendant le lancement.
        if serveur.arret.load(Ordering::SeqCst) { let _ = enfant.kill(); return; }
        *place = Some(enfant);
    }
    let app = app.clone();
    let debut = Instant::now();
    // Consomme le flux (sinon le pipe se remplit et bloque node) + journalise.
    tauri::async_runtime::spawn(async move {
        while let Some(ev) = rx.recv().await {
            match ev {
                CommandEvent::Stdout(b) => log(&format!("[node] {}", String::from_utf8_lossy(&b).trim_end())),
                CommandEvent::Stderr(b) => log(&format!("[node!] {}", String::from_utf8_lossy(&b).trim_end())),
                CommandEvent::Error(e)  => log(&format!("[node ERR] {e}")),
                CommandEvent::Terminated(t) => { log(&format!("[node exit] {:?}", t.code)); break; }
                _ => {}
            }
        }
        if app.state::<Serveur>().arret.load(Ordering::SeqCst) { return; }
        // Le port est pris par un autre programme : ce n'est pas le serveur qui ne
        // tient pas. On attend qu'il se libère, sans user les relances.
        if port_pris(PORT) {
            log("[inko] port occupé par un autre programme : en attente");
            std::thread::spawn(move || {
                while port_pris(PORT) {
                    std::thread::sleep(Duration::from_secs(2));
                    if app.state::<Serveur>().arret.load(Ordering::SeqCst) { return; }
                }
                if !app.state::<Serveur>().arret.load(Ordering::SeqCst) { lancer_serveur(&app, 0); }
            });
            return;
        }
        // Un serveur qui a tenu une minute repart de zéro.
        let essais = if debut.elapsed() > Duration::from_secs(60) { 1 } else { essais + 1 };
        let Some(attente) = attente_relance(essais) else { log("[inko] le serveur ne tient pas : relances abandonnées"); return };
        log(&format!("[inko] serveur arrêté sans demande : relance {essais} dans {attente:?}"));
        std::thread::spawn(move || {
            std::thread::sleep(attente);
            if !app.state::<Serveur>().arret.load(Ordering::SeqCst) { lancer_serveur(&app, essais); }
        });
    });
}

/// Arrête le serveur, puis la MariaDB qu'il a lancée. Une seule fois : la
/// fenêtre détruite et la sortie de l'app y passent toutes les deux.
///
/// La MariaDB embarquée survivrait au kill du sidecar (les handlers `exit` de
/// node ne tournent pas sur TerminateProcess). On arrête UNIQUEMENT celle de
/// nos resources, reconnue à son chemin (DESK-04) : jamais un MariaDB personnel
/// de l'utilisateur. On attend la fin de la commande et on signale l'échec :
/// sinon la base reste en mémoire et le port est occupé au lancement suivant.
///
/// Audit DESK-03 : elle n'est fournie que sur Windows (voir prep.js). Ailleurs
/// l'app utilise une base externe qu'elle ne doit surtout pas arrêter.
fn arreter_serveur(app: &tauri::AppHandle) {
    let Some(serveur) = app.try_state::<Serveur>() else { return };
    if serveur.arret.swap(true, Ordering::SeqCst) { return; }
    let enfant = serveur.enfant.lock().ok().and_then(|mut g| g.take());
    // PLT-04 : hors de Windows, on demande l'arrêt au lieu de tuer. Le serveur ferme alors
    // sa base lui-même ; tué net, il l'aurait laissée tourner seule.
    #[cfg(unix)]
    let enfant = enfant.and_then(|e| if arret_demande(e.pid()) { None } else { Some(e) });
    if let Some(Err(e)) = enfant.map(|e| e.kill()) { log(&format!("[inko] arrêt du serveur en échec : {e}")); }
    #[cfg(windows)]
    {
        let Ok(resources) = app.path().resource_dir() else { return };
        let base = resources.join("resources").join("mariadb").to_string_lossy().to_string();
        // Une apostrophe se double dans une chaîne PowerShell ('C:\Users\L''ami\…').
        let base = base.strip_prefix(r"\\?\").unwrap_or(&base).replace('\'', "''");
        // Une base déjà fermée, ou qui se ferme pendant la commande, n'est pas un échec : seule
        // compte celle qui tourne encore après.
        let commande = format!(
            "$l = @(Get-Process mariadbd -ErrorAction SilentlyContinue | Where-Object {{ $_.Path -and $_.Path.StartsWith('{base}\\', 'OrdinalIgnoreCase') }}); \
             if ($l.Count) {{ $l | Stop-Process -Force -ErrorAction SilentlyContinue; $l | Wait-Process -Timeout 5 -ErrorAction SilentlyContinue }}; \
             $r = @($l | Where-Object {{ -not $_.HasExited }}); \
             if ($r.Count) {{ [Console]::Error.WriteLine('toujours en marche : ' + ($r.Id -join ', ')); exit 1 }}; exit 0"
        );
        match std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &commande])
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .output()
        {
            Ok(out) if !out.status.success() => log(&format!(
                "[inko] arrêt de la MariaDB embarquée en échec : {}",
                String::from_utf8_lossy(&out.stderr).trim()
            )),
            Err(e) => log(&format!("[inko] impossible de lancer l'arrêt de la MariaDB embarquée ({e})")),
            _ => {}
        }
    }
}

/// SIGTERM, puis cinq secondes au plus pour que le port se libère.
#[cfg(unix)]
fn arret_demande(pid: u32) -> bool {
    if !std::process::Command::new("kill").arg(pid.to_string()).status().map(|s| s.success()).unwrap_or(false) { return false; }
    let debut = Instant::now();
    while debut.elapsed() < Duration::from_secs(5) {
        if !port_pris(PORT) { return true; }
        std::thread::sleep(Duration::from_millis(100));
    }
    false
}

/// La sortie franche : la fenêtre disparaît tout de suite, la sauvegarde du jour
/// (DAT-06) se fait avant que le serveur soit arrêté.
fn sortir(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window(fenetres::PRINCIPALE) { let _ = w.hide(); }
    fenetres::enregistrer_lectures(app);
    if let Some(j) = app.try_state::<JetonLancement>() { sauvegarder_avant_fermeture(&j.0); }
    app.exit(0);
}

fn main() {
    portable::preparer();
    tauri::Builder::default()
        // Doit etre enregistre EN PREMIER : c'est lui qui decide si ce
        // processus a le droit d'exister. Fermer la fenetre reduit Inko dans
        // la zone de notification (audit AMEL-93) ; recliquer sur le raccourci
        // lancait alors une seconde app complete, sidecar compris, qui se
        // disputait le port 8088 avec la premiere. Le second lancement rend
        // desormais simplement la fenetre existante.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            fenetres::montrer(app, fenetres::PRINCIPALE);
            // PLT-06 / PLT-07 : le second lancement apportait un fichier ou un lien.
            recevoir_ouvertures(app, ouvertures_de(args.into_iter().skip(1)));
        }))
        .manage(Ouvertures::default())
        .manage(Serveur::default())
        .manage(fenetres::Lecteur::default())
        // UXD-25 : chaque fenêtre rouvre là où on l'a laissée. Le greffon ignore
        // une place gardée sur un écran débranché depuis.
        .plugin(tauri_plugin_window_state::Builder::default()
            .with_state_flags(fenetres::memoire())
            .with_filename(portable::places())
            .with_filter(|etiquette| etiquette == fenetres::PRINCIPALE || fenetres::est_lecteur(etiquette))
            .build())
        .plugin(fenetres::greffon())
        .plugin(tauri_plugin_shell::init())
        // DSK-05 : notifications Windows natives (nouveaux chapitres, fenêtre réduite).
        .plugin(tauri_plugin_notification::init())
        // Audit AMEL-93 : le mode « hub » suppose une app toujours active —
        // les autres appareils de la maison tapent sur ce serveur. Sans
        // demarrage au login, il faut penser a ouvrir Inko avant de lire sur
        // son telephone, ce qui vide le mode hub de son interet.
        //
        // Le plugin est CHARGE mais l'option reste DESACTIVEE par defaut :
        // decider tout seul qu'un logiciel se lance a l'ouverture de session
        // n'est pas une amelioration, c'est une intrusion.
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .invoke_handler(tauri::generate_handler![autostart_actif, definir_autostart, jeton_lancement, ouvrir_site, ouvertures_en_attente, lire_fichier, annoncer,
            fenetres::ouvrir_lecteur, fenetres::lecteur_a_part, fenetres::definir_lecteur_a_part, menu::traduire_menu])
        .setup(|app| {
            // PLT-06 / PLT-07 : lancé par un double-clic sur un fichier ou par un lien.
            if let Some(o) = app.try_state::<Ouvertures>() {
                if let Ok(mut f) = o.file.lock() { f.extend(ouvertures_de(std::env::args().skip(1))); }
            }

            fenetres::relire_choix(app.handle());

            let jeton = jeton_aleatoire();
            app.manage(JetonLancement(jeton));
            lancer_serveur(app.handle(), 0);
            // ── Icone de zone de notification (audit AMEL-93) ──
            // Fermer la fenetre arretait le serveur : sur un hub, ca coupe la
            // lecture des autres appareils sans prevenir. On propose donc de
            // continuer en arriere-plan, avec un menu explicite — et « Quitter
            // Inko » reste la sortie franche, distincte du bouton de fermeture.
            let menu = menu::construire(app.handle())?;
            let _ = TrayIconBuilder::with_id("inko-tray")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Inko — serveur actif")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, ev| menu::choisir(app, ev.id().as_ref()))
                .on_tray_icon_event(|tray, event| {
                    // Clic gauche sur l'icone = rouvrir. C'est le geste attendu,
                    // et sans lui l'app parait perdue une fois reduite.
                    if let tauri::tray::TrayIconEvent::Click { button, button_state, .. } = event {
                        if button == tauri::tray::MouseButton::Left
                            && button_state == tauri::tray::MouseButtonState::Up
                        {
                            fenetres::montrer(tray.app_handle(), fenetres::PRINCIPALE);
                        }
                    }
                })
                .build(app);

            Ok(())
        })
        .on_window_event(|window, event| {
            // PLT-06 : un fichier glissé sur la fenêtre s'ouvre comme au double-clic.
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                let args = paths.iter().map(|p| p.to_string_lossy().to_string());
                recevoir_ouvertures(window.app_handle(), ouvertures_de(args));
                return;
            }
            // Audit AMEL-93 : la croix REDUIT au lieu de tuer le serveur.
            // Sur un hub, fermer la fenetre coupait la lecture des autres
            // appareils sans le dire. La sortie franche existe toujours :
            // « Quitter Inko » dans le menu de la zone de notification.
            //
            // UXD-25 : cela ne vaut que pour la fenêtre principale. La fenêtre
            // d'un site se ferme pour de bon ; cachée, elle ne revenait plus.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                match window.label() {
                    fenetres::PRINCIPALE => {
                        api.prevent_close();
                        fenetres::garder_places(window.app_handle());
                        // PLT-09 : une clé se retire. Rien ne doit rester ouvert derrière.
                        if portable::donnees().is_some() { sortir(window.app_handle()); } else { let _ = window.hide(); }
                    }
                    l if fenetres::est_lecteur(l) => {
                        api.prevent_close();
                        fenetres::fermer_lecteur(window.app_handle(), l);
                    }
                    _ => {}
                }
                return;
            }
            // Fermer une fenêtre de lecture ou de site n'arrête pas le serveur.
            if window.label() != fenetres::PRINCIPALE { return; }
            if let tauri::WindowEvent::Destroyed = event { arreter_serveur(window.app_handle()); }
        })
        .build(tauri::generate_context!())
        .expect("erreur au lancement d'Inko")
        // `app.exit` sort sans détruire la fenêtre : l'arrêt ne tient donc pas à
        // elle, sinon node gardait son port et l'app ne se rouvrait plus.
        .run(|app, event| match event {
            tauri::RunEvent::Exit => { arreter_serveur(app); portable::balayer(app); }
            // PLT-04 : macOS n'écrit ni le fichier ni le lien sur la ligne de commande,
            // il les annonce. Un clic sur l'icône du Dock ramène la fenêtre réduite.
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => recevoir_ouvertures(app, ouvertures_de(urls.iter().map(|u| u.to_string()))),
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen { .. } => fenetres::montrer(app, fenetres::PRINCIPALE),
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::{attente_relance, lien_annonce, ouvertures_de, port_pris, RELANCES_MAX};

    #[test]
    fn port_occupe_puis_libre() {
        let prise = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = prise.local_addr().unwrap().port();
        assert!(port_pris(port));
        drop(prise);
        assert!(!port_pris(port));
    }

    #[test]
    fn relances_de_plus_en_plus_espacees() {
        let s = |n| attente_relance(n).map(|d| d.as_secs());
        assert_eq!([s(1), s(2), s(3), s(6), s(8)], [Some(1), Some(2), Some(4), Some(30), Some(30)]);
        assert_eq!(s(RELANCES_MAX + 1), None);
    }

    #[test]
    fn une_notification_n_ouvre_qu_un_lien_inko() {
        let l = |s: &str| lien_annonce(Some(s.to_string()));
        assert_eq!(l("inko://serie?id=1"), vec![("lien".to_string(), "inko://serie?id=1".to_string())]);
        assert!(l("https://exemple.fr/").is_empty());
        assert!(l("/etc/hostname").is_empty());
        assert!(lien_annonce(None).is_empty());
    }

    #[test]
    fn trie_liens_et_fichiers_lisibles() {
        let dir = std::env::temp_dir().join(format!("inko-ouvertures-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let livre = dir.join("Tome 1.CBZ");
        std::fs::write(&livre, b"PK").unwrap();
        let texte = dir.join("photo.png");
        std::fs::write(&texte, b"x").unwrap();
        let r = ouvertures_de(vec![
            "--flag".to_string(),
            livre.to_string_lossy().to_string(),
            texte.to_string_lossy().to_string(),
            dir.join("absent.epub").to_string_lossy().to_string(),
            dir.to_string_lossy().to_string(),
            "inko://serie?id=1".to_string(),
            format!("inko://{}", "x".repeat(3000)),
        ]);
        let seul = ouvertures_de(vec!["--flag".to_string(), texte.to_string_lossy().to_string()]);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(seul, vec![("refus".to_string(), "photo.png".to_string())]);
        assert!(ouvertures_de(vec!["--flag".to_string()]).is_empty());
        assert_eq!(r.len(), 2);
        assert_eq!(r[0].0, "fichier");
        assert!(r[0].1.ends_with("Tome 1.CBZ"));
        assert_eq!(r[1], ("lien".to_string(), "inko://serie?id=1".to_string()));
    }
}
