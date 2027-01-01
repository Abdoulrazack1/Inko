// ============================================================
// Le menu près de l'horloge (M44)
// ------------------------------------------------------------
// Les gestes qu'on fait sans vouloir d'abord la fenêtre : reprendre, aller à
// une page, démarrer avec Windows, quitter. Les mots sont en français ici ; la
// page envoie les autres langues dès qu'elle s'ouvre (`traduire_menu`).
// ============================================================
use std::collections::HashMap;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::{AppHandle, Manager, Wry};

use crate::fenetres;

/// Ce que chaque ligne ouvre. « reprendre » : la page trouve la dernière
/// lecture elle-même (?reprendre=1, global.js).
const PAGES: &[(&str, &str, &str)] = &[
    ("reprendre", "Reprendre la lecture", "/accueil.html?reprendre=1"),
    ("bibliotheque", "Bibliothèque", "/bibliotheque.html"),
    ("recherche", "Recherche", "/recherche.html"),
    ("telechargements", "Téléchargements", "/downloads.html"),
    ("parametres", "Paramètres", "/parametres.html"),
];
const DEMARRAGE: &str = "demarrage";
/// Une ligne de menu reste une ligne.
const LONGUEUR_MAX: usize = 60;

pub struct Horloge {
    lignes: Vec<(&'static str, MenuItem<Wry>)>,
    demarrage: Option<CheckMenuItem<Wry>>,
}

pub fn construire(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let ligne = |id: &str, texte: &str| MenuItem::with_id(app, id, texte, true, None::<&str>);
    let ouvrir = ligne("ouvrir", "Ouvrir Inko")?;
    let quitter = ligne("quitter", "Quitter Inko")?;
    let menu = Menu::with_items(app, &[&ouvrir])?;
    let mut lignes = vec![("ouvrir", ouvrir)];
    for (i, &(id, texte, _)) in PAGES.iter().enumerate() {
        if i == 1 { menu.append(&PredefinedMenuItem::separator(app)?)?; }
        let l = ligne(id, texte)?;
        menu.append(&l)?;
        lignes.push((id, l));
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    // PLT-09 : une clé retirée ne peut pas démarrer avec Windows.
    let demarrage = match crate::autostart_actif(app.clone()) {
        Ok(actif) => {
            let c = CheckMenuItem::with_id(app, DEMARRAGE, "Démarrer avec l’ordinateur", true, actif, None::<&str>)?;
            menu.append(&c)?;
            Some(c)
        }
        Err(_) => None,
    };
    menu.append(&quitter)?;
    lignes.push(("quitter", quitter));
    app.manage(Horloge { lignes, demarrage });
    Ok(menu)
}

/// La coche suit le réglage, qu'il change ici ou dans les Paramètres.
pub fn cocher_demarrage(app: &AppHandle, actif: bool) {
    if let Some(c) = app.try_state::<Horloge>().and_then(|h| h.demarrage.clone()) { let _ = c.set_checked(actif); }
}

fn page_de(id: &str) -> Option<&'static str> {
    PAGES.iter().find(|p| p.0 == id).map(|p| p.2)
}

pub fn choisir(app: &AppHandle, id: &str) {
    match id {
        "ouvrir" => fenetres::montrer(app, fenetres::PRINCIPALE),
        // Quitter par le menu doit VRAIMENT quitter : c'est le seul geste qui
        // arrete le serveur volontairement.
        "quitter" => crate::sortir(app),
        DEMARRAGE => {
            let avant = crate::autostart_actif(app.clone()).unwrap_or(false);
            let obtenu = crate::definir_autostart(app.clone(), !avant).unwrap_or(avant);
            cocher_demarrage(app, obtenu);
        }
        _ => if let Some(page) = page_de(id) {
            fenetres::montrer(app, fenetres::PRINCIPALE);
            // Tant que le serveur démarre, la fenêtre montre l'écran
            // d'ouverture, qui n'a pas ces pages : on l'y laisse.
            if let Some(w) = app.get_webview_window(fenetres::PRINCIPALE) {
                let _ = w.eval(&format!("if (location.hostname === '127.0.0.1') location.href = '{page}'"));
            }
        },
    }
}

/// Un texte venu de la page : une seule ligne, courte, jamais vide.
fn texte_propre(t: &str) -> Option<String> {
    let t: String = t.chars().filter(|c| !c.is_control()).take(LONGUEUR_MAX).collect();
    let t = t.trim().replace('&', "&&");   // « & » seul soulignerait la lettre suivante
    if t.is_empty() { None } else { Some(t) }
}

#[tauri::command]
pub fn traduire_menu(app: AppHandle, textes: HashMap<String, String>) {
    let Some(h) = app.try_state::<Horloge>() else { return };
    for (id, ligne) in &h.lignes {
        if let Some(t) = textes.get(*id).and_then(|t| texte_propre(t)) { let _ = ligne.set_text(t); }
    }
    if let (Some(c), Some(t)) = (&h.demarrage, textes.get(DEMARRAGE).and_then(|t| texte_propre(t))) { let _ = c.set_text(t); }
}

#[cfg(test)]
mod tests {
    use super::{page_de, texte_propre, PAGES};

    #[test]
    fn chaque_ligne_ouvre_une_page_d_inko() {
        for (id, _, page) in PAGES {
            assert!(page.starts_with('/') && page.contains(".html") && !page.contains('\''), "{id}");
        }
        assert_eq!(page_de("parametres"), Some("/parametres.html"));
        assert_eq!(page_de("inconnu"), None);
    }

    #[test]
    fn un_texte_reste_une_ligne_courte() {
        assert_eq!(texte_propre("  Biblio\nthek "), Some("Bibliothek".into()));
        assert_eq!(texte_propre("Notes & avis"), Some("Notes && avis".into()));
        assert_eq!(texte_propre(" \n"), None);
        assert_eq!(texte_propre(&"a".repeat(200)).unwrap().len(), 60);
    }
}
