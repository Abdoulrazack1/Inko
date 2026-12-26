//! PLT-09 : Inko sur une clé USB.
//!
//! Un fichier `portable.txt` à côté de l'application change une seule chose :
//! où tout s'écrit. La base, les réglages, les sauvegardes et les données de la
//! fenêtre vont dans `Donnees`, à côté de l'application, et rien ne reste sur
//! l'ordinateur prêté. L'installeur ne pose jamais ce fichier.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use tauri::Manager;

const MARQUE: &str = "portable.txt";
const DONNEES: &str = "Donnees";
/// Pas 3406 : une base laissée par un Inko installé sur ce PC n'est pas la nôtre.
const PORT_BASE: &str = "3407";

fn donnees_de(executable: &Path) -> Option<PathBuf> {
    let dossier = executable.parent()?;
    dossier.join(MARQUE).is_file().then(|| dossier.join(DONNEES))
}

/// Le dossier des données de la version portable, ou rien pour l'application installée.
pub fn donnees() -> Option<&'static Path> {
    static D: OnceLock<Option<PathBuf>> = OnceLock::new();
    D.get_or_init(|| donnees_de(&std::env::current_exe().ok()?)).as_deref()
}

/// À appeler en premier : le serveur, la base et WebView2 lisent ces variables
/// quand ils démarrent. Aucun autre fil n'existe encore.
pub fn preparer() {
    let Some(d) = donnees() else { return };
    let temporaire = d.join("Temp");
    let _ = std::fs::create_dir_all(&temporaire);
    std::env::set_var("APPDATA", d);
    std::env::set_var("TEMP", &temporaire);
    std::env::set_var("TMP", &temporaire);
    std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", d.join("Fenetre"));
    std::env::set_var("INKO_PORTABLE", "1");
    std::env::set_var("INKO_EMBEDDED_DB_PORT", PORT_BASE);
}

/// Où le greffon garde la place des fenêtres : son nom de fichier est ajouté au
/// dossier de Windows, et un chemin complet le remplace.
pub fn places() -> String {
    let nom = tauri_plugin_window_state::DEFAULT_FILENAME;
    donnees().map(|d| d.join(nom).to_string_lossy().into_owned()).unwrap_or_else(|| nom.into())
}

/// Tauri et le greffon des fenêtres créent leurs dossiers chez l'utilisateur, même
/// quand rien n'y va. `remove_dir` n'efface qu'un dossier vide : ceux d'un Inko
/// installé sur le même ordinateur ne risquent rien.
pub fn balayer(app: &tauri::AppHandle) {
    if donnees().is_none() { return; }
    for d in [app.path().app_config_dir(), app.path().app_local_data_dir()].into_iter().flatten() {
        let _ = std::fs::remove_dir(d);
    }
}

#[cfg(test)]
mod tests {
    use super::donnees_de;

    #[test]
    fn seule_la_marque_rend_l_application_portable() {
        let d = std::env::temp_dir().join(format!("inko-portable-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let exe = d.join("inko.exe");
        let sans = donnees_de(&exe);
        std::fs::write(d.join("portable.txt"), b"").unwrap();
        let avec = donnees_de(&exe);
        std::fs::remove_dir_all(&d).unwrap();
        assert_eq!(sans, None);
        assert_eq!(avec, Some(d.join("Donnees")));
    }
}
