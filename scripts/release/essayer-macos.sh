#!/usr/bin/env bash
# PLT-04 : ouvrir Inko.app, vérifier sa base, le fermer. Sur une machine d'essai.
#   bash scripts/release/essayer-macos.sh chemin/Inko.app
set -euo pipefail
app=$(cd "$1" && pwd)
donnees=$(mktemp -d)
# Un dossier personnel neuf et aucun MySQL en vue : jamais une vraie bibliothèque.
export HOME=$donnees TMPDIR=$donnees DB_PORT=39999
adresse=http://127.0.0.1:8088/api/health
sante() { curl -fsS --max-time 2 "$adresse" 2>/dev/null; }
rater() { echo "✖ $1"; tail -n 60 "$donnees/inko-tauri.log" || true; exit 1; }

sante >/dev/null && rater 'le port 8088 est déjà pris'
codesign --verify --deep "$app" || rater 'la signature locale est cassée'
lsregister=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
[ -x "$lsregister" ] && "$lsregister" -f "$app"
liens=$(plutil -extract CFBundleURLTypes xml1 -o - "$app/Contents/Info.plist")
[[ $liens == *'<string>inko</string>'* ]] || rater 'les liens inko:// ne sont pas déclarés'
types=$(plutil -extract CFBundleDocumentTypes xml1 -o - "$app/Contents/Info.plist")
[[ $types == *cbz* ]] || rater 'les CBZ ne sont pas déclarés'

"$app/Contents/MacOS/inko" &
fenetre=$!
for _ in $(seq 1 120); do sante >/dev/null && break; kill -0 $fenetre 2>/dev/null || rater 'Inko s’est arrêté au démarrage'; sleep 1; done
etat=$(sante) || rater 'le serveur ne répond pas après deux minutes'
echo "✔ démarré : $etat"
[[ $etat == *'"db":"up"'* ]] || rater 'la base ne répond pas'
prise=$(find "$donnees" -name inko.pid)
[ -n "$prise" ] || rater 'la base n’est pas dans le dossier d’Inko'
base=$(cat "$prise")

kill $fenetre
for _ in $(seq 1 30); do kill -0 "$base" 2>/dev/null || break; sleep 1; done
kill -0 "$base" 2>/dev/null && rater 'la base tourne encore après la fermeture'
sante >/dev/null && rater 'le serveur répond encore après la fermeture'
echo '✔ fermé : ni serveur ni base'
