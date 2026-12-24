// ============================================================
// test/unit/hors-ligne/derniers.test.js — DL-10
// ------------------------------------------------------------
// Serveur éteint, une page reprend sa dernière réponse. Un geste fait
// entre-temps doit s'y voir : un favori ajouté dans le train absent de la
// bibliothèque, dans le train, ferait croire qu'il est perdu.
'use strict';

const { test, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const JS = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js');
const ouvertes = [];
afterEach(() => { while (ouvertes.length) ouvertes.pop().close(); });

function page(...fichiers) {
    const win = new JSDOM('<!doctype html>', { url: 'http://localhost:8088/accueil.html', runScripts: 'outside-only' }).window;
    ouvertes.push(win);
    win.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
    win.localStorage.setItem('mh_session', JSON.stringify({ user: { id: 1, username: 'x' } }));
    for (const f of fichiers) win.eval(fs.readFileSync(path.join(JS, f), 'utf8'));
    return win;
}
const appliquer = (...a) => JSON.parse(JSON.stringify(page('derniers.js').MHDerniers.appliquer(...a)));
const AT = Date.UTC(2026, 11, 24, 6);

test('favoris : ajout, retrait et catégorie en attente se voient', () => {
    const garde = [{ id: 'a', title: 'A', category: null }, { id: 'b/1', title: 'B' }];
    const r = appliquer('/me/favorites', garde, [
        { method: 'POST', path: '/me/favorites', body: { mangaId: 'c', title: 'C', source: 's' }, at: AT },
        { method: 'POST', path: '/me/favorites', body: { mangaId: 'a', title: 'déjà là' }, at: AT },
        { method: 'DELETE', path: '/me/favorites/b%2F1', at: AT },
        { method: 'PUT', path: '/me/favorites/a/category', body: { category: 'Du soir' }, at: AT },
    ]);
    assert.deepStrictEqual(r.map((f) => [f.id, f.title, f.category ?? null]), [['c', 'C', null], ['a', 'A', 'Du soir']]);
    assert.strictEqual(garde.length, 2, 'la réponse gardée n’est pas modifiée');
});

test('listes : seule la liste visée change, sans doublon', () => {
    const r = appliquer('/me/lists', [{ id: 3, items: [{ id: 'a' }, { id: 'b' }], mangaIds: ['a', 'b'] }, { id: 4, items: [{ id: 'a' }], mangaIds: ['a'] }], [
        { method: 'DELETE', path: '/me/lists/3/items/a', at: AT },
        { method: 'POST', path: '/me/lists/3/items', body: { mangaId: 'b', title: 'B' }, at: AT },
        { method: 'POST', path: '/me/lists/3/items', body: { mangaId: 'c' }, at: AT },
    ]);
    assert.deepStrictEqual(r.map((l) => l.mangaIds), [['b', 'c'], ['a']]);
});

test('notes : une note neuve ne se glisse ni dans une recherche, ni chez une autre série', () => {
    const garde = { notes: [{ id: 7, body: 'vieille', mangaId: 'a' }], total: 1 };
    const file = [
        { method: 'POST', path: '/me/notes', body: { mangaId: 'a', body: 'neuve' }, at: AT },
        { method: 'PUT', path: '/me/notes/7', body: { body: 'corrigée' }, at: AT },
    ];
    const lire = (c, f = file) => { const r = appliquer(c, garde, f); return [r.total, ...r.notes.map((n) => n.body)]; };
    assert.deepStrictEqual(lire('/me/notes?limit=50'), [2, 'neuve', 'corrigée']);
    assert.deepStrictEqual(lire('/me/notes?manga=a'), [2, 'neuve', 'corrigée']);
    assert.deepStrictEqual(lire('/me/notes?manga=b'), [1, 'corrigée']);
    assert.deepStrictEqual(lire('/me/notes?q=x'), [1, 'corrigée']);
    assert.deepStrictEqual(lire('/me/notes?limit=50&offset=50'), [1, 'corrigée']);
    assert.deepStrictEqual(lire('/me/notes', [{ method: 'DELETE', path: '/me/notes/7', at: AT }]), [0]);
});

test('corriger ou effacer une note pas encore partie ne touche que la file', async () => {
    const win = page('api.js');
    const file = () => JSON.parse(win.localStorage.getItem('inko_offline_queue_v1') || '[]');
    await win.API.me.addNote({ mangaId: 'a', body: 'brouillon' });
    const id = 'attente-' + file()[0].at;
    assert.deepStrictEqual({ ...(await win.API.me.updateNote(id, { body: 'au propre' })) }, { ok: true, enAttente: true });
    assert.deepStrictEqual(file().map((e) => [e.method, e.body.body]), [['POST', 'au propre']]);
    await win.API.me.removeNote(id);
    assert.deepStrictEqual(file(), [], 'rien ne partira : la note n’a jamais existé ailleurs');
});

test('ranger dans une liste puis en sortir, hors ligne, ne rejoue que le retrait', async () => {
    const win = page('api.js');
    await win.API.me.addToList(3, 'a', { title: 'A' });
    await win.API.me.addToList(4, 'a', { title: 'A' });
    await win.API.me.removeFromList(3, 'a');
    const file = JSON.parse(win.localStorage.getItem('inko_offline_queue_v1'));
    assert.deepStrictEqual(file.map((e) => e.method + ' ' + e.path), ['POST /me/lists/4/items', 'DELETE /me/lists/3/items/a']);
});

test('ni jeton, ni clé, ni réglage de compte n’est gardé ; la déconnexion efface tout', () => {
    const src = fs.readFileSync(path.join(JS, 'api.js'), 'utf8');
    const re = new RegExp(/const A_GARDER = \/(.+)\/;/.exec(src)[1]);
    for (const c of ['/me/favorites', '/me/lists', '/me/notes', '/me/stats', '/me/stats/periode', '/me/library']) assert.ok(re.test(c), c);
    for (const c of ['/me/api-tokens', '/me/settings', '/me/cles-acces', '/me/2fa', '/me/sessions', '/me/anilist-links', '/me/notif-canaux', '/me/liseuse', '/me/opds', '/me/export', '/auth/me', '/me/parental']) assert.ok(!re.test(c), c);
    assert.match(src, /function clearLocalUserData\([^)]*\) \{\s*oublierBase\('inko-derniers'\)/);
});
