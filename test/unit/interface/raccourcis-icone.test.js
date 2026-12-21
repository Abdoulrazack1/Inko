// PLT-13 : « Prêter » depuis l'icône, et la tuile des réglages rapides.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('../../helpers/dom');
const RACINE = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8');

/** Rejoue le bloc de global.js avec une fausse `location` (celle de jsdom est figée). */
function rejouer(w, location) {
    const bloc = /\(function inviteSiDemande\(\) \{[\s\S]*?\n    \}\)\(\);/.exec(lire('web', 'assets', 'js', 'global.js'))[0];
    new w.Function('location', bloc)(location);
}

test('?invite=1 pose le mode invité et recharge la page sans le paramètre', () => {
    let vers = null;
    const w = loadScripts(['storage.js'], { url: 'http://localhost:8088/accueil.html?invite=1&x=2#h' });
    rejouer(w, { href: w.location.href, replace: (u) => { vers = u; } });
    assert.strictEqual(w.Storage.getPref('modeInvite'), true);
    assert.strictEqual(vers, '/accueil.html?x=2#h');
});

test('sans le paramètre, rien ne change', () => {
    const w = loadScripts(['storage.js'], { url: 'http://localhost:8088/accueil.html' });
    let appele = false;
    rejouer(w, { href: w.location.href, replace: () => { appele = true; } });
    assert.notStrictEqual(w.Storage.getPref('modeInvite'), true);
    assert.strictEqual(appele, false);
});

test('« Prêter » dans la PWA et dans l’APK ; la tuile ouvre la reprise', () => {
    const man = JSON.parse(lire('web', 'manifest.webmanifest'));
    assert.ok(man.shortcuts.some((s) => s.url === '/accueil.html?invite=1'));
    const manifeste = lire('android', 'app', 'src', 'main', 'AndroidManifest.xml');
    assert.match(manifeste, /android:name="\.TuileReprise"[\s\S]*?BIND_QUICK_SETTINGS_TILE[\s\S]*?action\.QS_TILE/);
    const tuile = lire('android', 'app', 'src', 'main', 'java', 'app', 'inko', 'mobile', 'TuileReprise.java');
    assert.match(tuile, /RaccourcisPlugin\.EXTRA, "accueil\.html\?reprendre=1"/);
    assert.match(tuile, /SDK_INT >= 34/);
    assert.match(lire('android', 'app', 'src', 'main', 'res', 'values', 'strings.xml'), /name="tuile_reprendre"/);
});
