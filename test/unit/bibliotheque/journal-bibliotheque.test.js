// FEA-04 : le journal de la bibliothèque dit quoi, quand, et depuis où.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const P = fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'parametres.js'), 'utf8').replace(/\r\n/g, '\n');

function regrouper() {
    const m = /    const VERBES_JOURNAL = \{[\s\S]*?\n    window\.MH\._regrouperJournal = regrouperJournal;/.exec(P);
    assert.ok(m, 'le bloc du journal doit rester repérable');
    const win = { MH: {} };
    new Function('window', m[0])(win);
    return win.MH._regrouperJournal;
}

test('497 retraits dans la même minute, depuis cet ordinateur : une seule ligne', () => {
    const ev = Array.from({ length: 497 }, () => ({ type: 'unfavorite', at: '2026-11-09T12:11:30Z', origine: 'web · Chrome/142 · local' }));
    const l = regrouper()(ev);
    assert.strictEqual(l.length, 1);
    assert.strictEqual(l[0].texte, '497 séries retirées, depuis cet ordinateur');
});

test('chaque provenance est dite en clair', () => {
    const f = regrouper();
    const une = (origine) => f([{ type: 'favorite', at: '2026-12-05T10:00:00Z', origine, title: 'Berserk' }])[0].texte;
    assert.strictEqual(une('android · Chrome/131 · réseau'), 'série ajoutée : « Berserk », depuis le téléphone');
    assert.strictEqual(une('bureau · Edg/142 · local'), 'série ajoutée : « Berserk », depuis l’application de bureau');
    assert.strictEqual(une('web · Firefox/140 · réseau'), 'série ajoutée : « Berserk », depuis un autre appareil du réseau');
    assert.strictEqual(une('web · HeadlessChrome/140 · local · automate'), 'série ajoutée : « Berserk », depuis un programme automatique');
    assert.strictEqual(une(null), 'série ajoutée : « Berserk »', 'une action d’avant DAT-02 n’a pas d’origine');
});

test('une autre minute, un autre appareil ou un autre geste ouvrent une nouvelle ligne ; les lectures sont ignorées', () => {
    const l = regrouper()([
        { type: 'unfavorite', at: '2026-12-05T10:00:10Z', origine: 'web · Chrome · local' },
        { type: 'unfavorite', at: '2026-12-05T10:00:50Z', origine: 'web · Chrome · local' },
        { type: 'unfavorite', at: '2026-12-05T10:00:55Z', origine: 'android · Chrome · réseau' },
        { type: 'read', at: '2026-12-05T10:00:56Z' },
        { type: 'status_change', at: '2026-12-05T10:01:00Z', origine: 'web · Chrome · local' },
    ]);
    assert.deepStrictEqual(l.map(x => x.texte), [
        '2 séries retirées, depuis cet ordinateur',
        '1 série retirée, depuis le téléphone',
        '1 statut changé, depuis cet ordinateur',
    ]);
});

test('le client se nomme à chaque écriture, et le serveur rend l’origine', () => {
    const api = fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'api.js'), 'utf8');
    assert.match(api, /opts\.headers\['X-Inko-Client'\] = window\.Capacitor\?\.isNativePlatform\?\.\(\) \? 'android' : \(window\.__TAURI__ \? 'bureau' : 'web'\);/);
    const ctrl = fs.readFileSync(path.join(ROOT, 'server', 'controllers', 'compte', 'activite.js'), 'utf8');
    assert.match(ctrl, /origine: r\.origine \|\| null,/);
});
