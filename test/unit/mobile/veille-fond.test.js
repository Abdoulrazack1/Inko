'use strict';
// MOB-29 : la page invisible qu'Android ouvre application fermée. Le côté Java
// est imité ; ce qu'elle dépose, et ce que l'application en reprend, est réel.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const lire = (f) => fs.readFileSync(path.join(__dirname, '../../../web/assets/js', f), 'utf8');
const memoire = (depart = {}) => { const m = new Map(Object.entries(depart).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), json: (k) => JSON.parse(m.get(k) || 'null') }; };
const biblio = (favorites, reste = {}) => ({ favorites, library: {}, readChapters: {}, progress: {}, notifWatch: {}, notifications: [], notifPrefs: { everyHours: 4 }, ...reste });
const MD = (id, last = 5) => ({ mangaId: id, title: id.toUpperCase(), source: 'mangadex', lastChapter: last });

/** Ouvre la page. `http` : ce que répond le côté Java à chaque demande. */
async function fond(ls, { sources, http } = {}) {
    const demandes = [];
    const w = { URLSearchParams, URL, TextEncoder, btoa, Date, console, Promise, crypto, clearTimeout, addEventListener() {}, navigator: { onLine: true }, INKO_FOND_SEUL: true,
        setTimeout: (f, ms) => (ms >= 5000 ? 0 : setTimeout(f, 0)), localStorage: ls, document: { readyState: 'complete', addEventListener() {} } };
    w.window = w;
    const fini = new Promise((ok) => {
        w.InkoPont = { fini: (j) => ok(JSON.parse(j)), http: (id, j) => { const d = JSON.parse(j); demandes.push(d); setTimeout(() => w.InkoPontRendre(id, ...http(d)), 0); } };
    });
    w.INKO_SOURCES_EMBARQUEES = { pret: Promise.resolve(), repondre: async (chemin) => {
        const id = /mangas\/([^/]+)\//.exec(chemin)[1];
        if (http) { const r = await w.Capacitor.Plugins.CapacitorHttp.request({ url: 'https://site.test/' + id, headers: { Accept: 'application/json' } }); return { results: JSON.parse(r.data) }; }
        return { results: sources[id] };
    } };
    vm.createContext(w);
    for (const f of ['veille-retour.js', 'nouveautes-regles.js', 'canaux-regles.js', 'canaux-seul.js', 'veille-seule.js', 'veille-fond.js']) vm.runInContext(lire(f), w);
    return { rendu: await fini, demandes };
}
/** L'application s'ouvre : veille-retour.js, tel que chaque page le charge. */
function ouvrir(ls) {
    const w = { localStorage: ls, Date, document: { visibilityState: 'visible', addEventListener: (_, f) => { w.revenir = f; } } };
    w.window = w;
    vm.createContext(w);
    vm.runInContext(lire('veille-retour.js'), w);
    return w;
}

test('la page de fond annonce, dépose à part, et l’application range à son ouverture', async () => {
    const ls = memoire({ inko_moi_local: biblio([MD('a'), MD('b')]) }), avant = ls.m.get('inko_moi_local');
    const { rendu } = await fond(ls, { sources: { a: [{ id: 'c6', chapter: 6 }], b: [{ id: 'c5', chapter: 5 }] } });
    assert.deepEqual([rendu.vues, rendu.echecs, rendu.annonces.length], [2, 0, 1]);
    assert.deepEqual(rendu.annonces[0], { titre: 'Nouveau chapitre', corps: 'A · Chap. 6', lien: '/chapitre.html?manga=a&chapter=c6&source=mangadex', type: 'new_chapter' });
    assert.equal(ls.m.get('inko_moi_local'), avant, 'la bibliothèque n’est jamais réécrite de là-bas');
    ouvrir(ls);
    const s = ls.json('inko_moi_local');
    assert.deepEqual([s.favorites[0].lastChapter, s.favorites[0].unreadCount, s.notifications.length], [6, 1, 1]);
    assert.equal(ls.getItem('inko_veille_attente'), null);
    const deux = await fond(ls, { sources: {} });
    assert.equal(deux.rendu.annonces.length, 0, 'plus rien n’est dû');
});

test('deux passages sans ouvrir l’application : rien ne se perd, rien ne se redit', async () => {
    const ls = memoire({ inko_moi_local: biblio([MD('a'), MD('b')]) });
    await fond(ls, { sources: { a: [{ id: 'c6', chapter: 6 }], b: [{ id: 'c6', chapter: 6 }] } });
    // Quatre heures plus tard.
    const f = ls.json('inko_veille_attente');
    f.favoris.forEach((x) => { x.checkedAt = new Date(Date.now() - 5 * 3600e3).toISOString(); });
    ls.setItem('inko_veille_attente', JSON.stringify(f));
    const { rendu } = await fond(ls, { sources: { a: [{ id: 'c6', chapter: 6 }], b: [{ id: 'c7', chapter: 7 }, { id: 'c6', chapter: 6 }] } });
    assert.equal(rendu.annonces.length, 0, 'le premier non lu de B est déjà annoncé');
    ouvrir(ls);
    const s = ls.json('inko_moi_local');
    assert.deepEqual([s.favorites.map((x) => x.lastChapter), s.notifications.length], [[6, 7], 2]);
});

test('une page ouverte derrière garde ce qu’elle sait, et range à son retour', async () => {
    const ls = memoire({ inko_moi_local: biblio([MD('a')]) });
    const w = ouvrir(ls), vivante = ls.json('inko_moi_local');
    let enregistree = 0;
    w.INKO_MOI_LOCAL = { _etat: () => vivante, _ecrire: () => { enregistree++; } };
    await fond(ls, { sources: { a: [{ id: 'c6', chapter: 6 }] } });
    vivante.progress.a = { chapter: 5 };
    w.revenir();
    assert.deepEqual([vivante.favorites[0].lastChapter, vivante.progress.a.chapter, enregistree], [6, 5, 1]);
    w.revenir();
    assert.equal(enregistree, 1);
});

test('un canal relié reçoit la même annonce, avant que la page se ferme', async () => {
    const canal = { id: 1, type: 'gotify', reglage: { adresse: 'https://g.test/message', jeton: 'k' }, actif: true };
    const ls = memoire({ inko_moi_local: biblio([MD('a')]), inko_canaux: { canaux: [canal], file: [], n: 1 } });
    const { rendu, demandes } = await fond(ls, { http: (d) => (d.url.endsWith('/a') ? [200, {}, '[{"id":"c6","chapter":6}]'] : [200, {}, '{}']) });
    assert.equal(rendu.annonces.length, 1);
    const g = demandes[1];
    assert.deepEqual([g.url, g.methode, g.suivre, g.entetes['X-Gotify-Key'], JSON.parse(g.corps).message], ['https://g.test/message', 'POST', false, 'k', 'A · Chap. 6']);
    assert.ok(ls.json('inko_canaux').canaux[0].envoyeAt);
});

test('le réseau passe par Android ; une panne ou un PC relié se disent', async () => {
    const ls = memoire({ inko_moi_local: biblio([MD('a'), MD('b')]) });
    const r = await fond(ls, { http: (d) => (d.url.endsWith('/a') ? [200, { 'Content-Type': 'application/json' }, '[{"id":"c9","chapter":9}]'] : [0, {}, 'Unable to resolve host']) });
    assert.deepEqual([r.rendu.vues, r.rendu.echecs, r.rendu.annonces.length], [2, 1, 1]);
    assert.deepEqual([r.demandes[0].methode, r.demandes[0].entetes.Accept, r.demandes[0].corps], ['GET', 'application/json', null]);
    ls.setItem('inko_hub_url', 'http://192.168.1.20:8088');
    assert.deepEqual((await fond(ls, { sources: {} })).rendu, { pc: true, annonces: [] });
});
