#!/usr/bin/env bash
# SRC-13 : essaie le module `moteur-mihon`, puis l'app, sur l'émulateur déjà démarré.
# Appelé par `.github/workflows/moteur-mihon-android.yml`.
set -euo pipefail

# L'émulateur se dit parfois prêt avant que son réseau trouve un site : `ping`
# écrit « PING nom (adresse) » dès que le nom est trouvé, même sans réponse.
hote=$(sed -E 's#^https?://([^/:]+).*#\1#' <<< "$DEPOT_MIHON")
for _ in $(seq 1 30); do
    trouve=$(adb shell ping -c 1 -W 1 "$hote" 2>&1 || true)
    [[ $trouve == PING* ]] && break
    sleep 2
done

adb install -r -t android/moteur-mihon/build/outputs/apk/androidTest/debug/moteur-mihon-debug-androidTest.apk
adb logcat -c || true
sortie=$(adb shell am instrument -w \
    -e depot "$DEPOT_MIHON" -e extension "$EXTENSION_MIHON" -e recherche "$RECHERCHE" \
    app.inko.mihon.test/androidx.test.runner.AndroidJUnitRunner)
adb logcat -d -s inko-mihon:I || true
echo "$sortie"
# `am instrument` rend 0 même quand un essai échoue : on lit son compte rendu.
if ! grep -qE "^OK \([0-9]+ tests?\)" <<< "$sortie"; then
    adb logcat -d "*:E" | tail -60
    echo "::error::L'essai du moteur Mihon a échoué."
    exit 1
fi

adb uninstall app.inko.mihon.test || true
# L'app est mise à jour, pas installée à neuf : c'est ce que vit une personne.
if [[ -f /tmp/ancienne.apk ]]; then
    adb install -r /tmp/ancienne.apk
    node scripts/mobile/essai-mihon-app.js --ancienne
fi
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
node scripts/mobile/essai-mihon-app.js /tmp
# M46 : les extensions de romans, dans la même app.
node scripts/mobile/essai-romans-app.js /tmp
