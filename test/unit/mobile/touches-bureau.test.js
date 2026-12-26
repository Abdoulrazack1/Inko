// MBW-12 : F11 et Ctrl + / − / 0 dans l'app de bureau.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const { loadGlobal } = require('../../helpers/dom');

function bureau() {
    const w = loadGlobal({ api: { isLoggedIn: () => false } });
    const etat = { w, plein: false, demandes: [], poses: [], prefs: {} };
    const fenetre = { isFullscreen: async () => etat.plein, setFullscreen: async (v) => { etat.plein = v; etat.demandes.push(v); } };
    w.__TAURI__ = { window: { getCurrentWindow: () => fenetre } };
    w.Storage = { getPref: (k) => etat.prefs[k], setPref: (k, v) => { etat.prefs[k] = v; } };
    w.Theme = { echelles: [90, 100, 115, 130, 150], applyEchelle: (v) => etat.poses.push(v) };
    w.eval(lire('web', 'assets', 'js', 'touches-bureau.js'));
    w.MH.touchesBureau();
    etat.appuyer = (o) => { const e = new w.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...o }); w.document.body.dispatchEvent(e); return e.defaultPrevented; };
    return etat;
}
const attendre = () => new Promise((r) => setTimeout(r, 5));

test('F11 met toute l’app en plein écran, puis l’en sort', async () => {
    const e = bureau();
    assert.ok(e.appuyer({ key: 'F11' }));
    await attendre();
    e.appuyer({ key: 'F11', repeat: true });
    await attendre();
    e.appuyer({ key: 'F11' });
    await attendre();
    assert.deepStrictEqual(e.demandes, [true, false], 'la touche tenue ne fait pas clignoter la fenêtre');
});

test('Ctrl + / − / 0 passent d’une taille à l’autre, sans dépasser, et la gardent', () => {
    const e = bureau();
    e.appuyer({ key: '+', ctrlKey: true });
    assert.strictEqual(e.prefs.echelle, '115');
    for (let i = 0; i < 5; i++) e.appuyer({ key: '=', ctrlKey: true });
    assert.strictEqual(e.prefs.echelle, '150');
    e.appuyer({ key: 'à', code: 'Digit0', ctrlKey: true });   // clavier français
    assert.strictEqual(e.prefs.echelle, '100');
    for (let i = 0; i < 3; i++) e.appuyer({ key: '-', ctrlKey: true });
    assert.strictEqual(e.prefs.echelle, '90');
    assert.strictEqual(e.poses.at(-1), 90);
});

test('sans Ctrl, ces touches restent à la page', () => {
    const e = bureau();
    assert.strictEqual(e.appuyer({ key: '+' }), false);
    assert.strictEqual(e.appuyer({ key: '0' }), false);
    assert.deepStrictEqual(e.poses, []);
});

test('dans le lecteur d’images, c’est la planche qui grandit', () => {
    const e = bureau(), pas = [];
    e.w.changeZoom = (d) => pas.push(d);
    e.w.zoomNormal = () => pas.push(0);
    e.appuyer({ key: '+', ctrlKey: true });
    e.appuyer({ key: '-', ctrlKey: true });
    e.appuyer({ key: '0', ctrlKey: true });
    assert.deepStrictEqual(pas, [10, -10, 0]);
    assert.deepStrictEqual(e.poses, []);
});

test('les deux fenêtres ont le droit de passer en plein écran', () => {
    for (const f of ['default.json', 'lecteur.json']) {
        assert.ok(JSON.parse(lire('desktop-tauri', 'src-tauri', 'capabilities', f)).permissions.includes('core:window:allow-set-fullscreen'), f);
    }
});
