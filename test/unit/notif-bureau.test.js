// DSK-05 : notification Windows quand l'app de bureau vit réduite.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const lire = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n');
const G = lire('assets', 'js', 'global.js');

function choisir() {
    const m = /function choisirAnnonces\(items, dejaVu\) \{[\s\S]*?\n    \}/.exec(G);
    assert.ok(m, 'choisirAnnonces doit rester repérable');
    return new Function(m[0] + '; return choisirAnnonces;')();
}
const n = (id, extra = {}) => ({ id, title: 'Série ' + id, body: 'Chapitre ' + id, read: false, ...extra });

test('n’annonce que ce qui est arrivé depuis, et jamais deux fois', () => {
    const f = choisir();
    const r1 = f([n(5), n(6), n(4)], 4);
    assert.deepStrictEqual(r1.annonces.map(a => a.title), ['Série 5', 'Série 6']);
    assert.strictEqual(r1.vu, 6);
    assert.deepStrictEqual(f([n(5), n(6)], r1.vu).annonces, [], 'déjà annoncées');
});

test('une notification déjà lue n’est pas annoncée', () => {
    assert.deepStrictEqual(choisir()([n(9, { read: true })], 0).annonces, []);
});

test('au-delà de trois, une seule annonce qui résume', () => {
    const r = choisir()([n(1), n(2), n(3), n(4), n(5)], 0);
    assert.deepStrictEqual(r.annonces, [{ title: 'Inko', body: '5 nouveautés dans ta bibliothèque' }]);
    assert.strictEqual(r.vu, 5);
});

test('seulement dans l’app de bureau, fenêtre masquée, et branché au démarrage des notifications', () => {
    assert.match(G, /const T = window\.__TAURI__;\n        if \(!T \|\| window\.MH\._notifBureau\) return;/);
    assert.match(G, /if \(vu < 0 \|\| document\.visibilityState === 'visible'\) return;/);
    assert.match(G, /function initNotifications\(\) \{\n        notificationsBureau\(\);/);
});

test('le greffon Tauri est enregistré et autorisé pour la fenêtre', () => {
    assert.match(lire('desktop-tauri', 'src-tauri', 'Cargo.toml'), /^tauri-plugin-notification = "2"$/m);
    assert.match(lire('desktop-tauri', 'src-tauri', 'src', 'main.rs'), /\.plugin\(tauri_plugin_notification::init\(\)\)/);
    assert.ok(JSON.parse(lire('desktop-tauri', 'src-tauri', 'capabilities', 'default.json')).permissions.includes('notification:default'));
});
