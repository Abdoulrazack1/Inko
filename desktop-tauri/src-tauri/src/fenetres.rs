// ============================================================
// Les fenêtres d'Inko (UXD-25)
// ------------------------------------------------------------
// « main » : l'application. « lecteur », « lecteur-2 »… : des lectures sorties
// de l'application, à poser sur un second écran ou côte à côte. Une par série
// (M43). Les fenêtres « site-… » (ouvrir_site) montrent un site et n'ont aucun
// droit.
//
// Quand on choisit de toujours lire à part, le tri se fait ici, au moment où
// la page change d'adresse : tous les chemins vers un chapitre passent par là
// (lien, bouton Reprendre, clavier), sans rien changer dans les pages.
// ============================================================
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Manager, Url, Wry};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

use crate::PORT;

pub const PRINCIPALE: &str = "main";
/// Les fenêtres de lecture, dans l'ordre où elles s'ouvrent. Chacune garde sa
/// place d'une fois sur l'autre. capabilities/lecteur.json donne la même liste.
const LECTEURS: [&str; 4] = ["lecteur", "lecteur-2", "lecteur-3", "lecteur-4"];

pub fn est_lecteur(etiquette: &str) -> bool { LECTEURS.contains(&etiquette) }

/// Ce qui est gardé d'une fois sur l'autre. Ni « visible » (l'app peut être
/// quittée depuis la zone de notification, donc cachée) ni les bordures.
pub fn memoire() -> StateFlags {
    StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED
}

/// Le temps laissé à la page pour enregistrer où l'on en est.
const DELAI_ENREGISTREMENT: Duration = Duration::from_millis(600);

#[derive(Default)]
pub struct Lecteur {
    a_part: AtomicBool,
    /// Change à chaque ouverture : une fermeture en cours ne détruit pas une
    /// fenêtre rouverte entre-temps.
    ouvertures: Mutex<HashMap<String, u64>>,
}

fn numero(app: &AppHandle, etiquette: &str) -> u64 {
    app.try_state::<Lecteur>()
        .and_then(|e| e.ouvertures.lock().ok().and_then(|o| o.get(etiquette).copied()))
        .unwrap_or(0)
}

fn compter_ouverture(app: &AppHandle, etiquette: &str) {
    if let Some(e) = app.try_state::<Lecteur>() {
        if let Ok(mut o) = e.ouvertures.lock() { *o.entry(etiquette.to_string()).or_insert(0) += 1; }
    }
}

fn est_inko(url: &Url) -> bool {
    url.scheme() == "http" && url.host_str() == Some("127.0.0.1") && url.port() == Some(PORT)
}

/// Un chapitre de manga ou de roman, servi par Inko.
fn est_lecture(url: &Url) -> bool {
    est_inko(url) && matches!(url.path(), "/chapitre.html" | "/lecture.html")
}

/// La série qu'une adresse de lecture montre : sa source et son numéro.
fn serie_lue(url: &Url) -> Option<(String, String)> {
    if !est_lecture(url) { return None; }
    let lire = |cle: &str| url.query_pairs().find(|(k, _)| k == cle).map(|(_, v)| v.into_owned());
    Some((lire("source").unwrap_or_default(), lire("manga")?))
}

/// Dans quelle fenêtre ouvrir `url` ? Celle qui lit déjà cette série, sinon une
/// neuve ; quand toutes servent, la première.
fn choisir_lecteur(url: &Url, ouvertes: &[(&'static str, Option<Url>)]) -> &'static str {
    let serie = serie_lue(url);
    if serie.is_some() {
        if let Some(f) = ouvertes.iter().find(|f| f.1.as_ref().and_then(serie_lue) == serie) { return f.0; }
    }
    LECTEURS.iter().copied().find(|l| !ouvertes.iter().any(|f| f.0 == *l)).unwrap_or(LECTEURS[0])
}

#[derive(Debug, PartialEq)]
enum Destination { Ici, Lecteur, Principale }

/// Où ouvrir l'adresse demandée par la fenêtre `etiquette` ?
fn destination(etiquette: &str, url: &Url, a_part: bool) -> Destination {
    match etiquette {
        PRINCIPALE if a_part && est_lecture(url) => Destination::Lecteur,
        // La fenêtre de lecture ne montre que des chapitres : la fiche de la
        // série, les réglages… s'ouvrent dans l'application.
        l if est_lecteur(l) && est_inko(url) && !est_lecture(url) => Destination::Principale,
        _ => Destination::Ici,
    }
}

/// Les arguments donnés à WebView2. Toutes les fenêtres partagent le même
/// dossier de données : WebView2 refuse d'en ouvrir une dont les arguments
/// diffèrent de la première. On reprend donc ceux de tauri.conf.json.
pub fn arguments_navigateur(app: &AppHandle) -> String {
    app.config().app.windows.first()
        .and_then(|w| w.additional_browser_args.clone())
        .unwrap_or_default()
}

pub fn montrer(app: &AppHandle, etiquette: &str) {
    if let Some(w) = app.get_webview_window(etiquette) {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// Toujours sur le fil principal : le greffon tient son verrou pendant qu'il
/// interroge les fenêtres. Demandé d'ailleurs, il attend le fil principal, qui
/// peut attendre ce même verrou pour un déplacement : l'application se fige.
pub fn garder_places(app: &AppHandle) {
    let a = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Err(e) = a.save_window_state(memoire()) {
            crate::log(&format!("[inko] place des fenêtres non gardée : {e}"));
        }
    });
}

fn ouvrir(app: &AppHandle, url: Url) -> Result<(), String> {
    let ouvertes: Vec<_> = LECTEURS.iter()
        .filter_map(|&l| app.get_webview_window(l).map(|w| (l, w.url().ok())))
        .collect();
    let etiquette = choisir_lecteur(&url, &ouvertes);
    compter_ouverture(app, etiquette);
    if let Some(w) = app.get_webview_window(etiquette) {
        w.navigate(url).map_err(|e| e.to_string())?;
        montrer(app, etiquette);
        return Ok(());
    }
    tauri::WebviewWindowBuilder::new(app, etiquette, tauri::WebviewUrl::External(url))
        .title("Inko")
        .inner_size(1000.0, 1000.0)
        .min_inner_size(420.0, 480.0)
        .decorations(false)
        .additional_browser_args(&arguments_navigateur(app))
        // Le nom du chapitre dans la barre des tâches et dans Alt+Tab.
        .on_document_title_changed(|w, titre| { let _ = w.set_title(&titre); })
        .build()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Avant de quitter : chaque fenêtre de lecture enregistre sa position.
pub fn enregistrer_lectures(app: &AppHandle) {
    for l in LECTEURS { enregistrer_lecture(app, l); }
}

/// Demande à la page de lecture d'enregistrer la position. Détruire la fenêtre
/// ne prévient pas la page : la dernière planche tournée serait perdue.
fn enregistrer_lecture(app: &AppHandle, etiquette: &str) {
    if let Some(w) = app.get_webview_window(etiquette) {
        let _ = w.hide();
        let _ = w.eval("window.dispatchEvent(new Event('pagehide'))");
    }
}

pub fn fermer_lecteur(app: &AppHandle, etiquette: &str) {
    garder_places(app);
    enregistrer_lecture(app, etiquette);
    let avant = numero(app, etiquette);
    let (app, etiquette) = (app.clone(), etiquette.to_string());
    std::thread::spawn(move || {
        std::thread::sleep(DELAI_ENREGISTREMENT);
        if numero(&app, &etiquette) != avant { return; }
        if let Some(w) = app.get_webview_window(&etiquette) { let _ = w.destroy(); }
        if let Some(w) = app.get_webview_window(PRINCIPALE) {
            let _ = w.eval("window.dispatchEvent(new Event('inko:lecteur-ferme'))");
        }
    });
}

/// Le tri des adresses. Créer ou détruire une fenêtre pendant que WebView2
/// attend la réponse bloquerait l'application : cela part dans une tâche.
pub fn greffon() -> TauriPlugin<Wry> {
    tauri::plugin::Builder::new("fenetres")
        .on_navigation(|vue, url| {
            let app = vue.app_handle().clone();
            let a_part = app.try_state::<Lecteur>().map(|e| e.a_part.load(Ordering::Relaxed)).unwrap_or(false);
            let url = url.clone();
            let etiquette = vue.label().to_string();
            match destination(&etiquette, &url, a_part) {
                Destination::Ici => true,
                Destination::Lecteur => {
                    tauri::async_runtime::spawn(async move {
                        if let Err(e) = ouvrir(&app, url) { crate::log(&format!("[inko] fenêtre de lecture : {e}")); }
                    });
                    false
                }
                Destination::Principale => {
                    tauri::async_runtime::spawn(async move {
                        if let Some(w) = app.get_webview_window(PRINCIPALE) { let _ = w.navigate(url); }
                        montrer(&app, PRINCIPALE);
                        fermer_lecteur(&app, &etiquette);
                    });
                    false
                }
            }
        })
        .build()
}

// ── Le choix « toujours lire à part » ───────────────────────
// Un fichier vide dans le dossier de l'app : présent, c'est oui.
fn fichier_choix(app: &AppHandle) -> Option<std::path::PathBuf> {
    crate::portable::donnees().map(|d| d.to_path_buf()).or_else(|| app.path().app_config_dir().ok()).map(|d| d.join("lecteur-a-part"))
}

pub fn relire_choix(app: &AppHandle) {
    let oui = fichier_choix(app).map(|f| f.exists()).unwrap_or(false);
    if let Some(e) = app.try_state::<Lecteur>() { e.a_part.store(oui, Ordering::Relaxed); }
}

#[tauri::command]
pub fn lecteur_a_part(app: AppHandle) -> bool {
    app.try_state::<Lecteur>().map(|e| e.a_part.load(Ordering::Relaxed)).unwrap_or(false)
}

#[tauri::command]
pub fn definir_lecteur_a_part(app: AppHandle, actif: bool) -> Result<bool, String> {
    let f = fichier_choix(&app).ok_or("Dossier de l’application introuvable")?;
    if actif {
        if let Some(d) = f.parent() { std::fs::create_dir_all(d).map_err(|e| e.to_string())?; }
        std::fs::write(&f, b"").map_err(|e| e.to_string())?;
    } else if f.exists() {
        std::fs::remove_file(&f).map_err(|e| e.to_string())?;
    }
    relire_choix(&app);
    Ok(lecteur_a_part(app))
}

/// Ouvre un chapitre à part. Asynchrone : créer une fenêtre depuis une commande
/// synchrone bloque sous Windows.
#[tauri::command]
pub async fn ouvrir_lecteur(app: AppHandle, adresse: String) -> Result<(), String> {
    let url = Url::parse(&format!("http://127.0.0.1:{PORT}/"))
        .and_then(|base| base.join(&adresse))
        .map_err(|_| "Adresse invalide".to_string())?;
    if !est_lecture(&url) { return Err("Adresse invalide".into()); }
    ouvrir(&app, url)
}

#[cfg(test)]
mod tests {
    use super::*;

    const LECTEUR: &str = LECTEURS[0];

    #[test]
    fn une_fenetre_par_serie() {
        let c = |manga: &str, chapitre: &str| u(&format!("http://127.0.0.1:8088/chapitre.html?manga={manga}&chapter={chapitre}&source=s"));
        assert_eq!(choisir_lecteur(&c("1", "a"), &[]), "lecteur");
        let une = [("lecteur", Some(c("1", "a")))];
        assert_eq!(choisir_lecteur(&c("1", "b"), &une), "lecteur", "même série, autre chapitre");
        assert_eq!(choisir_lecteur(&c("2", "a"), &une), "lecteur-2");
        assert_eq!(choisir_lecteur(&u("http://127.0.0.1:8088/lecture.html?manga=1&source=autre"), &une), "lecteur-2", "même numéro, autre source");
        // La première fermée, sa place se reprend ; toutes ouvertes, la première sert.
        assert_eq!(choisir_lecteur(&c("3", "a"), &[("lecteur-2", Some(c("2", "a")))]), "lecteur");
        let toutes: Vec<_> = LECTEURS.iter().map(|&l| (l, None)).collect();
        assert_eq!(choisir_lecteur(&c("9", "a"), &toutes), "lecteur");
    }

    #[test]
    fn chaque_fenetre_de_lecture_a_ses_droits() {
        let droits = include_str!("../capabilities/lecteur.json");
        for l in LECTEURS { assert!(droits.contains(&format!("\"{l}\"")), "{l}"); }
        assert!(est_lecteur("lecteur-4") && !est_lecteur("lecteur-5") && !est_lecteur(PRINCIPALE));
        assert_eq!(destination("lecteur-3", &u("http://127.0.0.1:8088/serie.html?id=1"), false), Destination::Principale);
    }

    fn u(s: &str) -> Url { Url::parse(s).unwrap() }

    #[test]
    fn un_chapitre_sort_seulement_si_on_l_a_choisi() {
        let c = u("http://127.0.0.1:8088/chapitre.html?manga=1&chapter=2");
        assert_eq!(destination(PRINCIPALE, &c, false), Destination::Ici);
        assert_eq!(destination(PRINCIPALE, &c, true), Destination::Lecteur);
        assert_eq!(destination(PRINCIPALE, &u("http://127.0.0.1:8088/lecture.html"), true), Destination::Lecteur);
        assert_eq!(destination(PRINCIPALE, &u("http://127.0.0.1:8088/serie.html?id=1"), true), Destination::Ici);
        assert_eq!(destination(LECTEUR, &c, true), Destination::Ici, "chapitre suivant");
    }

    #[test]
    fn la_fenetre_de_lecture_rend_le_reste_a_l_application() {
        for page in ["/serie.html?id=1", "/accueil.html", "/", "/parametres.html"] {
            assert_eq!(destination(LECTEUR, &u(&format!("http://127.0.0.1:8088{page}")), false), Destination::Principale);
        }
        assert_eq!(destination(LECTEUR, &u("https://exemple.test/chapitre.html"), false), Destination::Ici);
    }

    #[test]
    fn seules_les_pages_de_lecture_d_inko_comptent() {
        for a in ["https://exemple.test/chapitre.html", "http://127.0.0.1:9999/chapitre.html",
                  "http://127.0.0.1:8088/x/chapitre.html", "tauri://localhost/chapitre.html"] {
            assert!(!est_lecture(&u(a)), "{a}");
        }
        // Les fenêtres des sites ne sont jamais détournées.
        assert_eq!(destination("site-exemple-test", &u("http://127.0.0.1:8088/chapitre.html"), true), Destination::Ici);
    }
}
