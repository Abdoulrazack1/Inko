#!/usr/bin/env bash
# SRC-13 : essaie le module `moteur-mihon`, puis l'app, sur l'émulateur déjà démarré.
# Appelé par `.github/workflows/moteur-mihon-android.yml`.
set -euo pipefail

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
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
node scripts/mobile/essai-mihon-app.js /tmp
