// DSK-05 : notification Windows quand l'app de bureau vit réduite.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n');
const { loadGlobal } = require('../../helpers/dom');

/** Le module, chargé pour de vrai dans une fenêtre d'application simulée. */
function bureau({ tauri = true, items = [] } = {}) {
    const etat = { items, envoyees: [], minuteries: [] };
    const w = loadGlobal({ api: { isLoggedIn: () => true, notifications: { list: async () => ({ items: etat.items }), unread: async () => ({ unread: 0 }) } } });
    if (tauri) w.__TAURI__ = { core: { invoke: async (nom, o) => { assert.strictEqual(nom, 'annoncer'); etat.envoyees.push(o); } } };
    w.setInterval = (f) => { etat.minuteries.push(f); return 1; };
    w.eval(lire('web', 'assets', 'js', 'notifs-systeme.js'));
    etat.visible = (v) => Object.defineProperty(w.document, 'visibilityState', { configurable: true, get: () => (v ? 'visible' : 'hidden') });
    etat.w = w;
    return etat;
}
const choisir = () => bureau().w.MH._choisirAnnonces;
const egal = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m);   // objets d'une autre fenêtre
const n = (id, extra = {}) => ({ id, title: 'Série ' + id, body: 'Chapitre ' + id, read: false, ...extra });

test('n’annonce que ce qui est arrivé depuis, et jamais deux fois', () => {
    const f = choisir();
    const r1 = f([n(5), n(6), n(4)], 4);
    egal(r1.annonces.map(a => a.title), ['Série 5', 'Série 6']);
    assert.strictEqual(r1.vu, 6);
    egal(f([n(5), n(6)], r1.vu).annonces, [], 'déjà annoncées');
});

test('une notification déjà lue n’est pas annoncée', () => {
    egal(choisir()([n(9, { read: true })], 0).annonces, []);
});

test('au-delà de trois, une seule annonce qui résume', () => {
    const r = choisir()([n(1), n(2), n(3), n(4), n(5)], 0);
    egal(r.annonces, [{ title: 'Inko', body: '5 nouveautés dans ta bibliothèque', lien: 'inko://notifications' }]);
    assert.strictEqual(r.vu, 5);
});

test('fenêtre masquée : seules les nouveautés sont annoncées, une seule fois', async () => {
    const e = bureau({ items: [n(1), n(2)] });
    e.w.MH.notificationsBureau();
    await new Promise((r) => setTimeout(r, 10));
    e.items = [n(3), n(2), n(1)];
    e.visible(true);
    await e.minuteries[0]();
    egal(e.envoyees, [], 'fenêtre visible : la cloche suffit');
    e.visible(false);
    await e.minuteries[0]();
    egal(e.envoyees, [{ titre: 'Série 3', texte: 'Chapitre 3', lien: 'inko://notifications' }]);
    await e.minuteries[0]();
    assert.strictEqual(e.envoyees.length, 1);
});

test('MBW-09 : le clic mène à la page de la notification', () => {
    const w = bureau().w;
    w.eval(lire('web', 'assets', 'js', 'ouvrir-bureau.js'));
    const cible = (link) => w.MH._cibleLien(w.MH._choisirAnnonces([n(1, { link })], 0).annonces[0].lien);
    assert.strictEqual(cible('/serie.html?id=12&source=mangadex'), 'serie.html?id=12&source=mangadex');
    assert.strictEqual(cible('chapitre.html?manga=a%2Fb&chapter=3'), 'chapitre.html?manga=a%2Fb&chapter=3');
    for (const ailleurs of [null, '', '/parametres.html#backupCard', 'https://exemple.fr/serie.html', '//exemple.fr/serie.html']) assert.strictEqual(cible(ailleurs), 'notifications.html');
});

test('hors de l’app de bureau, rien ne se met en route', () => {
    const e = bureau({ tauri: false });
    e.w.MH.notificationsBureau();
    assert.strictEqual(e.minuteries.length, 0);
});

test('le greffon Tauri est enregistré et autorisé pour la fenêtre', () => {
    assert.match(lire('desktop-tauri', 'src-tauri', 'Cargo.toml'), /^tauri-plugin-notification = "2"$/m);
    assert.match(lire('desktop-tauri', 'src-tauri', 'src', 'main.rs'), /\.plugin\(tauri_plugin_notification::init\(\)\)/);
    assert.ok(JSON.parse(lire('desktop-tauri', 'src-tauri', 'capabilities', 'default.json')).permissions.includes('notification:default'));
});
