// ============================================================
// test/unit/hors-ligne/synchro.test.js — le téléphone et le PC, comme Spotify
// ------------------------------------------------------------
// Le téléphone est autonome : il écrit chez lui, note chaque modification
// dans une boîte d'envoi, la rejoue vers le PC quand il répond, puis reprend
// l'état fusionné du PC. Ces tests jouent un PC factice (fetch simulé).
'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..', '..');
const lire = (f) => fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', f), 'utf8');

/** Un PC factice : garde ce qu'on lui envoie, rend son propre état. */
function pcFactice() {
    const pc = { recus: [], joignable: true, favoris: [{ mangaId: 'pc-1', title: 'Lu sur le PC', source: 'mangadex' }],
        progress: { 'pc-1': { chapterId: 'x9', chapter: 9, page: 1 } }, noteId: 100 };
    pc.fetch = async (url, opts = {}) => {
        if (!pc.joignable) throw new TypeError('Failed to fetch');
        const chemin = url.replace(/^.*\/api/, '');
        const method = opts.method || 'GET';
        const corps = opts.body ? JSON.parse(opts.body) : null;
        const rep = (data) => ({ ok: true, status: 200, json: async () => data });
        if (chemin === '/health') return rep({ ok: true });
        if (method !== 'GET') {
            pc.recus.push({ method, chemin, corps, auth: opts.headers?.Authorization });
            if (chemin === '/me/favorites' && method === 'POST') pc.favoris.push({ mangaId: corps.mangaId, title: corps.title });
            if (chemin === '/me/notes' && method === 'POST') return rep({ ok: true, note: { id: ++pc.noteId, ...corps } });
            return rep({ ok: true });
        }
        if (chemin === '/me/favorites') return rep(pc.favoris);
        if (chemin === '/me/progress') return rep(pc.progress);
        if (chemin === '/me/read-chapters') return rep({ 'pc-1': [{ chapterId: 'x1', chapter: 1 }] });
        if (chemin.startsWith('/me/notes')) return rep({ notes: [], total: 0 });
        if (chemin === '/me/lists') return rep([]);
        if (chemin === '/me/library') return rep([{ mangaId: 'pc-1', status: 'reading' }]);
        return { ok: false, status: 404, json: async () => ({ error: 'inconnu' }) };
    };
    return pc;
}

// Les minuteries de synchro (3 min) garderaient le processus en vie.
const fenetres = [];
after(() => fenetres.forEach(w => w.close()));

function telephone({ hub = 'http://pc:8088', donneesLocales = null } = {}) {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', runScripts: 'outside-only' });
    const w = dom.window;
    fenetres.push(w);
    const pc = pcFactice();
    w.fetch = pc.fetch;
    w.INKO_HUB = hub;
    w.INKO_TOKEN = 'jeton-appareil';
    if (donneesLocales) w.localStorage.setItem('inko_moi_local', JSON.stringify(donneesLocales));
    w.eval(lire('moi-local.js'));
    w.eval(lire('synchro.js'));
    return { w, pc, ML: w.INKO_MOI_LOCAL, S: w.INKO_SYNCHRO };
}

test('une modification faite sur le téléphone part vers le PC, avec le jeton de l’appareil', async () => {
    const { ML, S, pc } = telephone();
    ML.repondre('POST', '/me/favorites', { mangaId: 'tel-1', title: 'Ajouté sur le téléphone', source: 'mangadex' });
    assert.equal(S.resume().enAttente, 1);
    const r = await S.synchroniser();
    assert.ok(r.ok);
    assert.ok(pc.recus.some(o => o.chemin === '/me/favorites' && o.corps.mangaId === 'tel-1'));
    assert.ok(pc.recus.every(o => o.auth === 'Bearer jeton-appareil'));
    assert.equal(S.resume().enAttente, 0);
});

test('PC injoignable : la modification attend, puis part à son retour', async () => {
    const { ML, S, pc } = telephone();
    pc.joignable = false;
    ML.repondre('PUT', '/me/progress/tel-1', { chapterId: 'c2', chapter: 2, page: 4 });
    const r = await S.synchroniser();
    assert.equal(r.ok, false);
    assert.equal(S.resume().enAttente, 1, 'rien ne se perd hors connexion');
    pc.joignable = true;
    await S.synchroniser();
    const envoi = pc.recus.find(o => o.chemin === '/me/progress/tel-1');
    assert.ok(envoi, 'la progression est partie au retour du PC');
    assert.ok(envoi.corps.clientAt, 'elle porte l’heure réelle de lecture, pour l’arbitrage');
});

test('le rapatriement apporte ce qui a été lu sur le PC', async () => {
    const { ML, S } = telephone();
    await S.synchroniser();
    const s = ML._etat();
    assert.ok(s.favorites.some(f => f.mangaId === 'pc-1'));
    assert.equal(s.progress['pc-1'].chapter, 9);
    assert.equal(s.readChapters['pc-1'][0].chapterId, 'x1');
    assert.equal(s.library['pc-1'].status, 'reading');
});

test('ce que le PC apporte se dit à la page ouverte, une fois, et seulement si quelque chose a bougé', async () => {
    const { w, S, pc } = telephone();
    let dits = 0;
    w.MH = { ...(w.MH || {}), changementsAilleurs: () => { dits++; } };
    await S.synchroniser();
    assert.equal(dits, 1, 'une série du PC vient d’arriver');
    await S.synchroniser();
    assert.equal(dits, 1, 'rien de neuf : la page n’est pas dérangée');
    pc.favoris[0].rythmeJours = 7;
    await S.synchroniser();
    assert.equal(dits, 1, 'ce qui ne se voit pas ne compte pas');
    pc.progress = { 'pc-1': { chapterId: 'x10', chapter: 10, page: 1 } };
    await S.synchroniser();
    assert.equal(dits, 2, 'un chapitre de plus a été lu sur le PC');
});

test('la progression d’une série ne garde que sa dernière valeur dans la boîte', () => {
    const { ML, S } = telephone({ hub: '' });
    ML.repondre('PUT', '/me/progress/m', { chapterId: 'c1', chapter: 1, page: 1 });
    ML.repondre('PUT', '/me/progress/m', { chapterId: 'c1', chapter: 1, page: 9 });
    assert.equal(S.resume().enAttente, 1);
});

test('première synchro : ce qui a été lu AVANT l’appairage n’est pas perdu', async () => {
    const { S, pc } = telephone({ donneesLocales: {
        version: 1,
        favorites: [{ mangaId: 'avant-1', title: 'Lu seul', source: 'mangadex' }],
        progress: { 'avant-1': { chapterId: 'a3', chapter: 3, page: 2, updatedAt: '2026-09-01T10:00:00Z' } },
        readChapters: { 'avant-1': [{ chapterId: 'a1', chapter: 1 }] },
        notes: [{ id: 'lxyz', mangaId: 'avant-1', body: 'une note écrite hors connexion' }],
    } });
    await S.synchroniser();
    const chemins = pc.recus.map(o => o.method + ' ' + o.chemin);
    assert.ok(chemins.includes('POST /me/favorites'));
    assert.ok(chemins.includes('PUT /me/progress/avant-1'));
    assert.ok(chemins.includes('POST /me/read-chapters/bulk'));
    assert.ok(chemins.includes('POST /me/notes'));
    const prog = pc.recus.find(o => o.chemin === '/me/progress/avant-1');
    assert.equal(prog.corps.clientAt, '2026-09-01T10:00:00Z', 'la date de lecture d’origine est conservée');
});

test('une note créée hors connexion puis modifiée garde son lien avec le PC', async () => {
    const { ML, S, pc } = telephone();
    await S.synchroniser();                         // première synchro faite
    pc.joignable = false;
    const n = ML.repondre('POST', '/me/notes', { mangaId: 'pc-1', body: 'brouillon' });
    ML.repondre('PUT', '/me/notes/' + n.id, { body: 'version finale' });
    pc.joignable = true;
    await S.synchroniser();
    const maj = pc.recus.find(o => o.method === 'PUT' && o.chemin.startsWith('/me/notes/'));
    assert.equal(maj.chemin, '/me/notes/' + pc.noteId, 'l’identifiant local est remplacé par celui du PC');
});

test('les réglages de l’appareil ne voyagent pas', () => {
    const { ML, S } = telephone({ hub: '' });
    ML.repondre('PUT', '/me/settings', { theme: 'dark' });
    assert.equal(S.resume().enAttente, 0);
});

// ── Journal de synchronisation ─────────────────────────────
//
// Ce qui est parti, ce qui est arrivé, ce qui a échoué. Le cas qui le rend
// nécessaire : une opération que le PC refuse (4xx) est RETIRÉE de la boîte
// pour ne pas bloquer la file — sans le journal, cette modification
// disparaissait sans autre trace qu'une ligne de console.

test('journal : un envoi accepté, un envoi refusé, puis le rapatriement', async () => {
    const tel = telephone();
    // Le PC refuse la note (400), accepte le favori.
    tel.w.fetch = async (url, opts) => (/\/me\/notes$/.test(url) && opts?.method === 'POST'
        ? { ok: false, status: 400, json: async () => ({ error: 'note trop longue' }) } : tel.pc.fetch(url, opts));
    tel.ML.repondre('POST', '/me/favorites', { mangaId: 'tel-1', title: 'Berserk', source: 'mangadex' });
    tel.ML.repondre('POST', '/me/notes', { mangaId: 'tel-1', text: 'x' });
    await tel.S.synchroniser();
    const j = JSON.parse(JSON.stringify(tel.S.journal()));
    const types = j.map(e => e.type);
    assert.ok(j.some(e => e.type === 'envoi' && e.libelle === 'Favori ajouté — Berserk'), JSON.stringify(j));
    const refus = j.find(e => e.type === 'refus');
    assert.ok(refus, 'le refus est écrit');
    assert.equal(refus.libelle, 'Note');
    assert.equal(refus.detail, 'note trop longue');
    assert.equal(types[0], 'rapatriement', 'le plus récent en tête');
    assert.equal(tel.S.resume().enAttente, 0, 'la note refusée a bien quitté la boîte — d\'où le journal');
});

test('journal : un PC éteint ne remplit pas le journal de la même ligne', async () => {
    const { S, pc } = telephone();
    pc.joignable = false;
    await S.synchroniser(); await S.synchroniser(); await S.synchroniser();
    const j = JSON.parse(JSON.stringify(S.journal()));
    assert.equal(j.length, 1);
    assert.equal(j[0].type, 'injoignable');
    assert.equal(j[0].n, 3);
});

test('journal : borné, pour ne pas faire enfler le stockage', () => {
    const src = lire('synchro.js');
    assert.match(src, /const MAX_JOURNAL = 200;/);
    assert.match(src, /j\.slice\(0, MAX_JOURNAL\)/);
});

test('une saga rangée sur le téléphone part vers le PC, même faite avant l’appairage (BIB-15)', async () => {
    const { ML, S, pc } = telephone({ donneesLocales: { favorites: [
        { mangaId: 'b', title: 'B', saga: 'Avant', sagaRang: 2 }, { mangaId: 'a', title: 'A', saga: 'Avant', sagaRang: 1 }, { mangaId: 'c', title: 'C' }] } });
    ML.repondre('PUT', '/me/sagas', { nom: 'Après', series: ['c'] });
    assert.ok((await S.synchroniser()).ok);
    assert.deepEqual(pc.recus.filter((o) => o.chemin === '/me/sagas').map((o) => [o.method, o.corps.nom, ...o.corps.series]),
        [['PUT', 'Avant', 'a', 'b'], ['PUT', 'Après', 'c'], ['PUT', 'Après', 'c']]);
});

test('un tome ajouté au téléphone part vers le PC (BIB-17)', async () => {
    const { ML, S, pc } = telephone();
    const r = ML.repondre('PUT', '/me/tomes/m1', { title: 'Un', total: 3, poser: [{ numero: 2, prix: 7 }, { numero: 1 }] });
    assert.deepEqual([...r.tomes].map((t) => [t.numero, t.prix]), [[1, null], [2, 7]]);
    assert.ok((await S.synchroniser()).ok);
    assert.equal(pc.recus.filter((o) => o.chemin === '/me/tomes/m1').length > 0, true);
    assert.equal(ML.repondre('PUT', '/me/tomes/m1', { oter: [1, 2] }).tomes.length, 0);
    assert.equal(ML.repondre('GET', '/me/tomes').length, 0);
});

test('une note donnée loin du PC part vers lui, et celles du PC arrivent (MBM-06)', async () => {
    const { w, ML, S, pc } = telephone({ donneesLocales: { version: 1, ratings: { a: { rating: 8, review: null, updatedAt: '2026-12-01T10:00:00Z' } } } });
    w.INKO_HORS_LIGNE = true;
    ML.repondre('PUT', '/ratings/b', { rating: 6, review: 'Bien.' });
    w.INKO_HORS_LIGNE = false;
    const base = w.fetch;
    w.fetch = async (url, o) => (/\/me\/ratings$/.test(url) ? { ok: true, status: 200, json: async () => [{ mangaId: 'pc-1', rating: 10, review: null, updatedAt: '2026-12-02T10:00:00Z' }] } : base(url, o));
    await S.synchroniser();
    const recus = pc.recus.filter((o) => o.chemin.startsWith('/ratings/')).map((o) => [o.chemin, o.corps.rating]);
    assert.ok(recus.some(([c, n]) => c === '/ratings/a' && n === 8) && recus.some(([c, n]) => c === '/ratings/b' && n === 6), JSON.stringify(recus));
    assert.deepEqual(Object.keys(ML._etat().ratings), ['pc-1']);
});

test('une copie rendue au téléphone relié repart vers le PC avant de recevoir (MOB-22)', async () => {
    const { w, ML, S, pc } = telephone();
    w.MH = { ...(w.MH || {}), charger: async (f) => w.eval(lire(f.replace('assets/js/', ''))) };
    await S.synchroniser();
    pc.recus.length = 0;
    assert.equal(ML.repondre('POST', '/me/import', { tables: {} }), ML.ABSENT, 'la copie d’un PC va au PC');
    assert.equal(ML.repondre('GET', '/me/export'), ML.ABSENT);
    await ML.repondre('POST', '/me/import', { donnees: { favorites: [{ mangaId: 'rendue', title: 'Rendue', source: 'mangadex' }] } });
    await S.synchroniser();
    assert.ok(pc.recus.some((o) => o.chemin === '/me/favorites' && o.corps.mangaId === 'rendue'));
    assert.ok(ML.repondre('GET', '/me/favorites').some((f) => f.mangaId === 'rendue'));
});

test('au premier appairage, catégories, étiquettes, signets et listes du téléphone partent aussi', async () => {
    const { S, pc } = telephone({ donneesLocales: { version: 1,
        favorites: [{ mangaId: 'a', title: 'A', source: 'mangadex', category: 'Voyage', etiquettes: ['prêté'] }, { mangaId: 'b', title: 'B', source: 'mangadex', category: 'Voyage' }],
        bookmarks: [{ id: 'l1', at: '2026-12-01T10:00:00Z', mangaId: 'a', chapterId: 'c1', page: 3 }],
        lists: [{ id: 'labc', name: 'Été', items: [{ mangaId: 'a', title: 'A' }] }] } });
    await S.synchroniser();
    const recu = (c) => pc.recus.filter((o) => o.chemin === c).map((o) => o.corps);
    assert.deepEqual(recu('/me/favorites/category-bulk'), [{ mangaIds: ['a', 'b'], category: 'Voyage' }]);
    assert.deepEqual(recu('/me/favorites/etiquettes'), [{ mangaIds: ['a'], ajouter: ['prêté'], retirer: [] }]);
    assert.deepEqual(recu('/me/bookmarks'), [{ mangaId: 'a', chapterId: 'c1', page: 3 }]);
    assert.deepEqual(recu('/me/lists'), [{ name: 'Été' }]);
    assert.ok(pc.recus.some((o) => /^\/me\/lists\/[^/]+\/items$/.test(o.chemin) && o.corps.mangaId === 'a'));
});

test('un téléphone déjà appairé envoie ses signets une fois, avant de recevoir ceux du PC', async () => {
    const { w, S, pc } = telephone({ donneesLocales: { version: 1, bookmarks: [{ id: 'l1', at: '2026-12-01T10:00:00Z', mangaId: 'a', chapterId: 'c1', page: 3 }] } });
    w.localStorage.setItem('inko_sync_etat', JSON.stringify({ premiere: true }));
    await S.synchroniser(); await S.synchroniser();
    assert.equal(pc.recus.filter((o) => o.chemin === '/me/bookmarks').length, 1);
});

test('une page ouverte juste après une synchronisation ne redemande pas tout au PC', async () => {
    const attendre = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
    const ouvrir = async (etat, boite = []) => {
        const { w, pc } = telephone();
        w.localStorage.setItem('inko_sync_etat', JSON.stringify({ premiere: true, erreur: null, ...etat }));
        w.localStorage.setItem('inko_sync_boite', JSON.stringify(boite));
        let demandes = 0;
        w.fetch = (...a) => { demandes++; return pc.fetch(...a); };
        await attendre(2800);
        return demandes;
    };
    const envoi = { m: 'POST', c: '/me/favorites', b: { mangaId: 'tel-1' }, at: Date.now() };
    const [recente, ancienne, enAttente, echec] = await Promise.all([
        ouvrir({ derniere: Date.now() }), ouvrir({ derniere: Date.now() - 120000 }),
        ouvrir({ derniere: Date.now() }, [envoi]), ouvrir({ derniere: Date.now(), erreur: 'Envoi interrompu' })]);
    assert.equal(recente, 0);
    assert.ok(ancienne > 5, 'plus d’une minute : on redemande');
    assert.ok(enAttente > 5, 'une modification attend : elle part');
    assert.ok(echec > 5, 'la dernière a échoué : on réessaie');
});

test('Android signale chaque variation du signal : seul un vrai changement de réseau compte', () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', runScripts: 'outside-only' });
    const w = dom.window;
    fenetres.push(w);
    let signaler;
    w.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { Network: { addListener: (nom, f) => { signaler = f; }, getStatus: async () => ({ connected: true, connectionType: 'wifi' }) } } };
    w.eval(lire('natif.js'));
    const vus = [];
    w.INKO_NATIF.surReseau((e) => vus.push(e.connecte ? e.type : 'aucun'));
    for (const [connected, connectionType] of [[true, 'wifi'], [true, 'wifi'], [true, 'wifi'], [false, 'none'], [false, 'none'], [true, 'wifi'], [true, 'cellular']]) signaler({ connected, connectionType });
    assert.deepEqual(vus, ['wifi', 'aucun', 'wifi', 'cellular']);
});
