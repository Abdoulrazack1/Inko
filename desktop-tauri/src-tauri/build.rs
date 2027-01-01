// Les commandes de l'application que l'interface peut appeler.
//
// Une fois lancée, la fenêtre affiche http://127.0.0.1:8088 : pour Tauri, une
// adresse distante. Il refuse alors toute commande qui n'est pas déclarée ici
// ET permise dans capabilities/ (« allow-… »). Sans cette liste, le démarrage
// avec Windows, l'ouverture d'un fichier et le site d'une source ne
// répondaient pas.
const COMMANDES: &[&str] = &[
    "autostart_actif",
    "definir_autostart",
    "jeton_lancement",
    "ouvrir_site",
    "ouvertures_en_attente",
    "lire_fichier",
    "annoncer",
    "ouvrir_lecteur",
    "lecteur_a_part",
    "definir_lecteur_a_part",
    "traduire_menu",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDES)),
    )
    .expect("préparation de l'application de bureau");
}
