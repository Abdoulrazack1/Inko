#!/usr/bin/env bash
# PLT-04 : installer le paquet, démarrer Inko, le fermer, le désinstaller.
#   bash scripts/release/essayer-linux.sh chemin/Inko_X.Y.Z_amd64.deb
# Sur une machine d'essai : le paquet y est vraiment installé.
set -euo pipefail
# MariaDB refuse de tourner en administrateur, et personne n’ouvre Inko ainsi.
[ "$(id -u)" != 0 ] || { echo '✖ à lancer avec un compte ordinaire'; exit 2; }
deb=$(realpath "$1")
donnees=$(mktemp -d)
# Un dossier personnel neuf, et aucun MySQL en vue : l'essai ne doit jamais se
# brancher sur une base de la machine.
export HOME=$donnees DB_PORT=39999
unset XDG_CONFIG_HOME XDG_DATA_HOME APPDATA
adresse=http://127.0.0.1:8088/api/health
rater() { echo "✖ $1"; echo '── inko.log ──'; find "$donnees" -name '*.log' -exec tail -n 30 {} + 2>/dev/null || true; tail -n 40 "${TMPDIR:-/tmp}/inko-tauri.log" || true; exit 1; }
sante() { curl -fsS --max-time 2 "$adresse" 2>/dev/null; }

sante >/dev/null && rater 'le port 8088 est déjà pris'
sudo apt-get install -y "$deb" >/dev/null
echo "✔ installé : $(dpkg-query -W -f '${Package} ${Version}, ${Installed-Size} Ko' inko)"
[ -z "$(dpkg -L inko | grep -x /usr/bin/node)" ] || rater 'le paquet prend la place de Node'
grep -q 'x-scheme-handler/inko' /usr/share/applications/*nko.desktop || rater 'les liens inko:// ne sont pas déclarés'

programme=$(dpkg -L inko | grep -ixE '/usr/bin/inko')
xvfb-run -a dbus-run-session -- "$programme" > "$donnees/sortie.log" 2>&1 &
lanceur=$!
for _ in $(seq 1 90); do sante >/dev/null && break; kill -0 $lanceur 2>/dev/null || rater 'Inko s’est arrêté au démarrage'; sleep 1; done
etat=$(sante) || rater 'le serveur ne répond pas après 90 s'
echo "✔ démarré : $etat"
grep -q '"majParPaquet":true' <<< "$etat" || rater 'la page proposerait le programme Windows'

base=$(find "$donnees" -name 'inko.pid' | head -1)
[ -n "$base" ] || rater 'la base n’est pas dans le dossier d’Inko'
pid_base=$(cat "$base")
fenetre=$(pgrep -f "^$programme" | head -1)

# Fermée par le système (fin de session) : ni serveur ni base ne doivent rester.
kill "$fenetre"
for _ in $(seq 1 30); do kill -0 "$pid_base" 2>/dev/null || break; sleep 1; done
kill -0 "$pid_base" 2>/dev/null && rater 'la base tourne encore après la fermeture'
sante >/dev/null && rater 'le serveur répond encore après la fermeture'
echo '✔ fermé : ni serveur ni base'

sudo apt-get remove -y inko >/dev/null
[ -e "$programme" ] && rater 'le programme est resté'
[ -n "$(find "$donnees" -name ibdata1)" ] || rater 'la désinstallation a touché à la bibliothèque'
echo '✔ désinstallé, bibliothèque gardée'
rm -rf "$donnees"
