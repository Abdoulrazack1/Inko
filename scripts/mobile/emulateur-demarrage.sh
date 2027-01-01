#!/usr/bin/env bash
# ============================================================
# emulateur-demarrage.sh — l'app s'ouvre-t-elle vraiment ?
# ------------------------------------------------------------
# Appelé par `.github/workflows/android-emulateur.yml`, une fois l'émulateur
# démarré et l'APK déjà construit.
#
# Pourquoi un fichier plutôt que des lignes dans le YAML : l'action
# `android-emulator-runner` exécute le `script` LIGNE PAR LIGNE, chacune dans
# son propre shell. Un `cd` ne survit pas à la ligne suivante — c'est ce qui a
# fait échouer la première tentative sur un « chmod: cannot access 'gradlew' »
# alors que le fichier était bien là.
#
# Ce script vérifie trois choses, dans l'ordre où elles cassent :
#   1. le processus tourne-t-il encore après le démarrage ?
#   2. logcat contient-il une exception fatale ?
#   3. qu'a chargé le WebView ? (et une capture, pour le voir)
set -euo pipefail

APK="android/app/build/outputs/apk/debug/app-debug.apk"
PAQUET="app.inko.mobile"

# Les contrôles lisent `< <(journal)`, jamais un tube vers `grep -q`. Sous
# `pipefail`, ce tube ment : grep s'arrête au premier résultat, adb échoue sur le tuyau
# fermé, et le tube rend « pas trouvé ». Constaté sur Android 15, dont le
# journal est long : l'écran de bienvenue y était, et le contrôle le niait.
# Dans l'autre sens, une vraie panne du WebView serait passée pour un succès.
journal() { adb logcat -d; }

echo "── installation ──"
adb install -r "$APK"

# `logcat -c` échoue sur les émulateurs API 26 (« failed to clear the 'main'
# log ») sans que rien ne soit cassé pour autant. Avec `set -e`, il faisait
# tomber tout le contrôle juste après une installation RÉUSSIE — un échec qui
# ne parlait pas de l'app.
adb logcat -c || echo "(logcat non vidé — sans conséquence sur ce contrôle)"

echo "── démarrage ──"
adb shell am start -n "$PAQUET/.MainActivity"

# On attend l'écran d'ouverture plutôt qu'une durée : 12 s suffisaient sur
# Android 8 et pas toujours sur Android 15, où le contrôle concluait « aucun
# écran » à une application encore en train de s'ouvrir.
for _ in $(seq 1 45); do
    sleep 2
    if grep -qE "inko-hub. (accueil-autonome|ecran-configuration)-affiche|inko-hub. etat=configure|FATAL EXCEPTION" < <(journal); then break; fi
done
sleep 2

echo "── le processus tourne-t-il encore ? ──"
if ! adb shell pidof "$PAQUET" > /dev/null 2>&1; then
    echo "::error::L'application s'est arrêtée après le démarrage."
    journal | tail -80
    exit 1
fi
echo "✔ processus vivant"

echo "── exceptions fatales ? ──"
if journal | grep -E "FATAL EXCEPTION|AndroidRuntime.*${PAQUET}"; then
    echo "::error::Exception fatale au démarrage."
    exit 1
fi
echo "✔ aucune exception fatale"

# Lancé à la main sur un seul essai : une demi-heure de moins pour le corriger.
if [[ "${ESSAI:-}" =~ ^[a-z]+$ ]]; then
    echo "── un seul essai : $ESSAI ──"
    exec node "scripts/mobile/essai-$ESSAI.js" /tmp
fi

# ── Le WebView s'est-il seulement construit ? ───────────────
# Premier passage de ce contrôle : il annonçait « processus vivant, aucune
# exception fatale » pendant que logcat contenait une pile `WebViewFactory`
# sur `CapacitorWebView.<init>` — l'image système `default` d'API 26
# n'embarque PAS de WebView. L'app tournait donc sans rien pouvoir afficher,
# et le contrôle passait.
#
# Un processus vivant ne prouve pas qu'une app affiche quelque chose. C'est
# précisément le genre de vert qui a laissé sortir deux installeurs desktop
# vides.
echo "── le WebView s'est-il construit ? ──"
if grep -qE "WebViewFactory.*(Error|Exception)|Cannot load WebView|No WebView installed" < <(journal); then
    echo "::error::Le WebView n'a pas pu être créé — l'application ne peut rien afficher."
    journal | grep -iE "WebViewFactory|WebViewLibraryLoader" | head -20
    exit 1
fi
echo "✔ WebView construit"

# Une CSP qui bloque, un fichier manquant ou un schéma refusé se voient ICI
# avant de se voir à l'écran — et un écran blanc ne dit jamais pourquoi.
echo "── ce que le WebView a chargé ──"
journal | grep -iE "Capacitor|chromium|Console" | tail -30 || true

# Le contenu embarqué a-t-il vraiment été servi ? Capacitor journalise l'URL
# chargée ; son absence signale un WebView qui n'a jamais atteint la page.
echo "── la page a-t-elle été chargée ? ──"
if grep -qiE "Loading app at|WebView loaded|Capacitor.*started" < <(journal); then
    echo "✔ page chargée"
else
    echo "::error::Aucune trace de chargement de page : l'écran serait vide."
    journal | grep -i capacitor | head -20
    exit 1
fi

# ── Les scripts se sont-ils exécutés ? ──────────────────────
# Premier passage avec un WebView réel : la page chargeait, et CHAQUE fichier
# JavaScript échouait sur « Uncaught SyntaxError: Unexpected token . » —
# l'opérateur `?.`, que le WebView d'Android 8 ne sait pas lire. L'app se
# serait ouverte sur un écran mort.
#
# Un avertissement n'aurait pas suffi : c'est une app inutilisable. Le contrôle
# ÉCHOUE donc, et le message dit quoi regarder.
echo "── erreurs de script dans la page ──"
# « Error injecting safe area CSS » n'est pas à nous : sur Android 15, Capacitor
# pousse les marges du système avant que la page n'existe, puis recommence une
# fois la page affichée (SystemBars.java). Ce message-là, et lui seul.
if journal | grep -v "Error injecting safe area CSS" \
    | grep -E "Capacitor/Console.*(SyntaxError|Uncaught|ReferenceError|TypeError)"; then
    echo "::error::Des scripts de l'application ont échoué — l'écran serait mort."
    echo "         Une SyntaxError signale du JavaScript trop récent pour ce WebView :"
    echo "         vérifier la transpilation dans scripts/mobile/build-mobile-www.js."
    exit 1
fi
echo "✔ aucun script en échec"

echo "── ressources refusées (CSP, fichier manquant) ? ──"
if journal | grep -iE "Capacitor/Console.*(refused|blocked|Failed to load)"; then
    echo "::warning::Des ressources ont été refusées — voir ci-dessus."
fi

# ── Sans hub, l'app propose-t-elle une issue ? ──────────────
#
# Ce contrôle exigeait jusqu'ici l'écran de CONFIGURATION : sans hub, l'app
# devait réclamer une adresse de serveur. C'était le mur qu'on a retiré —
# installer une application et tomber sur « configure un serveur » avant
# d'avoir rien vu, c'est demander à l'utilisateur de mériter son accès.
#
# L'inquiétude derrière le contrôle, elle, reste juste : « l'app démarre » ne
# veut rien dire si l'utilisateur se retrouve devant des pages vides sans
# comprendre ni savoir quoi faire. Ce qui est exigé, c'est donc une ISSUE —
# l'écran de bienvenue qui explique et propose de connecter un ordinateur, ou
# l'écran de configuration si on le demande.
echo "── sans hub, une issue est-elle proposée ? ──"
if grep -q "inko-hub. accueil-autonome-affiche" < <(journal); then
    echo "✔ écran de bienvenue affiché (mode autonome, connexion proposée)"
elif grep -q "inko-hub. ecran-configuration-affiche" < <(journal); then
    echo "✔ écran de configuration affiché"
elif grep -q "inko-hub. etat=configure" < <(journal); then
    echo "✔ hub déjà configuré sur cet appareil — aucun écran requis"
else
    echo "::error::Sans hub, l'app n'a proposé NI bienvenue NI configuration."
    echo "         L'utilisateur tomberait sur des pages vides, sans savoir quoi faire."
    journal | grep -i "inko-hub" | head -10
    exit 1
fi

adb exec-out screencap -p > /tmp/01-bienvenue.png

# L'APK de debug laisse son WebView se déboguer : on parle à son protocole par
# un port relayé. Le nom du socket porte le numéro du processus.
processus() { adb shell pidof "$PAQUET" | tr -d '\r' | awk '{print $1}'; }
PID=$(processus)
adb forward tcp:9333 "localabstract:webview_devtools_remote_$PID"

# Android 15 coupe parfois son lien adb dans la minute qui suit le démarrage,
# et le port relayé part avec. On renoue et on recommence une fois, à condition
# que l'application n'ait pas bougé : si elle est tombée, c'est elle la panne.
avec_lien() {
    local code=0
    "$@" || code=$?
    [ "$code" -eq 75 ] || return "$code"
    adb wait-for-device
    if [ "$(processus)" != "$PID" ]; then
        echo "::error::L'application s'est arrêtée en cours d'essai."
        journal | tail -80
        return 1
    fi
    echo "::notice::Le lien avec l'émulateur est tombé, l'application tourne toujours : on renoue et on recommence."
    adb forward tcp:9333 "localabstract:webview_devtools_remote_$PID"
    "$@"
}

# ── Traversée : chaque page montre-t-elle son contenu ? (MOB-07) ──
echo "── traversee de l'application ──"
adb logcat -c 2>/dev/null || true
avec_lien node scripts/mobile/captures-webview.js --port 9333 --dossier /tmp

echo "── ce que la console a dit ──"
journal | grep -iE "Capacitor/Console" | tail -40 | sed 's/.*Console: //' || true

echo "── les sources embarquees se sont-elles chargees ? ──"
if grep -q "inko-sources. extensions chargees" < <(journal); then
    journal | grep -o "\[inko-sources\].*" | tail -3
else
    echo "::warning::aucune trace de chargement d'extensions — la page des sources sera vide."
fi

# ── Fluidité sur ce WebView (PER-12, MOB-06) ────────────────
echo "── fluidite de la bibliotheque et du lecteur ──"
avec_lien node scripts/mobile/mesure-webview.js --port 9333 --budget

# ── Téléchargement en tâche de fond (DL-07) ─────────────────
echo "── le telechargement survit-il a l'application ? ──"
node scripts/mobile/essai-fond.js /tmp

# ── Nouveaux chapitres sans PC, application fermée (MOB-29) ──
echo "── le telephone cherche-t-il les nouveaux chapitres, application fermee ? ──"
node scripts/mobile/essai-veille.js /tmp

# ── Enregistrer et partager un fichier (MOB-31) ─────────────
echo "── un export arrive-t-il sur le telephone ? ──"
node scripts/mobile/essai-fichiers.js /tmp

# ── Les widgets (PLT-12) ────────────────────────────────────
echo "── les widgets se posent-ils sur l'ecran d'accueil ? ──"
node scripts/mobile/essai-widgets.js /tmp

# ── Le hub en https (CNF-10) ────────────────────────────────
echo "── le telephone reconnait-il son hub en https, et lui seul ? ──"
node scripts/mobile/essai-ancrage.js

# ── Casque et montre (PLT-15) ───────────────────────────────
echo "── les boutons d'un casque tournent-ils les pages ? ──"
node scripts/mobile/essai-casque.js /tmp

# ── La voix, écran éteint (ROM-07) ──────────────────────────
echo "── la voix lit-elle ecran eteint ? ──"
node scripts/mobile/essai-voix.js /tmp
