// ============================================================
// test/unit/mobile/migration-seul.test.js — changer une série de source sans PC (MBM-04)
// ------------------------------------------------------------
// Le téléphone refait le travail du PC : les calculs sont comparés à ceux de
// server/lib/appariement.js, et tout ce qui a bougé doit revenir à l'identique.
// ============================================================
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const pc = require('../../../server/lib/appariement');

const lire = (f) => fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', f), 'utf8');

const SOURCES = {
    morte: { id: 'morte', name: 'Morte', type: 'manga', capabilities: ['search'], search: async () => { throw new Error('HTTP 503'); }, chapters: async () => { throw new Error('HTTP 503'); } },
    vive: { id: 'vive', name: 'Vive', type: 'manga', capabilities: ['search'],
        search: async ({ q }) => ({ results: [{ id: 'v-autre', title: 'Kaze no Uta Zero' }, ...(q === 'Kaze no Uta' ? [{ id: 'v1', title: 'Kaze no Uta', cover: 'c.jpg' }] : [])] }),
        chapters: async () => ({ results: [4, 3, 2, 1].map((n) => ({ id: 'v1-' + n, chapter: String(n) })) }) },
    roman: { id: 'roman', name: 'Roman', type: 'novel', capabilities: ['search'], search: async () => ({ results: [{ id: 'r1', title: 'Kaze no Uta' }] }), chapters: async () => [] },
};

function telephone({ hub = null } = {}) {
    const w = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/', runScripts: 'outside-only' }).window;
    w.INKO_AUTONOME = true; w.INKO_HUB = hub;
    w.INKO_SOURCES_EMBARQUEES = { pret: Promise.resolve(), liste: Object.values(SOURCES), parId: (id) => SOURCES[id] || null };
    w.MH = { charger: async (f) => { if (!w.InkoMigrationSeul) w.eval(lire(f.replace('assets/js/', ''))); } };
    w.eval(lire('moi-local.js'));
    const M = w.INKO_MOI_LOCAL;
    return { w, M, r: (m, c, b) => M.repondre(m, c, b) };
}
/** Une série bien remplie, et une autre qui ne doit pas bouger. */
function remplir(r, M) {
    r('POST', '/me/favorites', { mangaId: 'z9', title: 'Autre', source: 'vive' });
    r('POST', '/me/favorites', { mangaId: 'a1', title: 'Kaze no Uta', source: 'morte', cover: 'a.jpg' });
    r('PUT', '/me/favorites/a1/category', { category: 'Voyage' });
    r('PUT', '/me/library/a1', { status: 'reading' });
    r('POST', '/me/read-chapters/bulk', { mangaId: 'a1', chapters: [1, 2, 3, 99].map((n) => ({ chapterId: 'a1-' + n, chapter: n })) });
    r('PUT', '/me/progress/a1', { chapterId: 'a1-3', chapter: 3, page: 7, source: 'morte' });
    r('POST', '/me/notes', { mangaId: 'a1', text: 'Une note', source: 'morte' });
    r('PUT', '/ratings/a1', { rating: 9, review: 'Belle.' });
    r('POST', '/me/bookmarks', { mangaId: 'a1', chapterId: 'a1-2', chapterNum: 2, page: 4, source: 'morte' });
    r('POST', '/me/bookmarks', { mangaId: 'a1', chapterId: 'a1-99', chapterNum: 99, page: 1, source: 'morte' });
    const l = r('POST', '/me/lists', { name: 'Été' });
    r('POST', `/me/lists/${l.id}/items`, { mangaId: 'a1', title: 'Kaze no Uta', source: 'morte' });
    return JSON.parse(JSON.stringify(M._etat()));
}
const TOUT = ['favori', 'progression', 'chapitres_lus', 'notes', 'notation', 'signets'];
const VERS = { de: { source: 'morte', mangaId: 'a1' }, vers: { source: 'vive', mangaId: 'v1', titre: 'Kaze no Uta', cover: 'c.jpg' }, conserver: TOUT };

test('les calculs du téléphone sont ceux du PC', async () => {
    const { w, r } = telephone();
    await r('GET', '/me/migrate');
    const c = w.InkoMigrationSeul._calculs;
    for (const [t, q] of [['One Piece', 'one-piece'], ['Solo Leveling', 'Solo'], ['Solo Apocalypse', 'Solo Leveling'], ['Été à Kyōto', 'ete a kyoto'], ['Le Solo de nuit', 'nuit solo'], ['', 'x'], ['x', '']])
        assert.equal(c.score(t, q), pc.scoreCandidat({ titre: t }, { titre: q }), `${t} / ${q}`);
    for (const n of ['143v2', 'Ch. 143 - Le duel', '143,5', 12, null, 'Prologue', NaN]) assert.equal(c.numero(n), pc.normaliserNumero(n), String(n));
    for (const t of ['Crazy Detective｜狂探', 'Laissez-moi｜我只想安静地打游戏｜Let me game', 'Simple', '']) assert.deepEqual([...c.variantes(t)], pc.variantesDeTitre(t));
    for (const [t, m] of [['Yotsuba to!', 'yotsuba'], ['Sousou no Frieren', 'frieren'], ['Été à Kyōto', 'kyoto'], ['Naruto', ''], ['One Six', ''], ['狂探', ''], ['', '']]) {
        assert.equal(c.motCle(t), m, t); assert.equal(pc.motCle(t), m, t);
    }
});

test('les correspondances viennent des autres sources du même genre, la meilleure en tête', async () => {
    const { r, M } = telephone(); remplir(r, M);
    const d = await r('GET', '/me/migrate/candidats?source=morte&mangaId=a1');
    assert.equal(d.sourcesInterrogees, 1, 'ni la source quittée, ni une source de romans');
    assert.deepEqual([...d.candidats].map((c) => c.id), ['v1', 'v-autre']);
    assert.equal(d.reference.titre, 'Kaze no Uta'); assert.equal(d.reference.chapitresLus, 4);
});

test('une source que le titre entier laisse muette est interrogée par son mot principal', async (t) => {
    const avant = SOURCES.vive.search, demandes = [];
    t.after(() => { SOURCES.vive.search = avant; });
    SOURCES.vive.search = async ({ q }) => { demandes.push(q); return { results: q === 'yotsuba' ? [{ id: 'y', title: 'Yotsuba&!' }, { id: 'x', title: 'Yotsubato Zero' }] : [] }; };
    const { r } = telephone();
    r('POST', '/me/favorites', { mangaId: 'y1', title: 'Yotsuba to!', source: 'morte' });
    const d = await r('GET', '/me/migrate/candidats?source=morte&mangaId=y1');
    assert.deepEqual([...d.candidats].map((c) => c.titre), ['Yotsuba&!'], 'un autre mot qui commence pareil est écarté');
    assert.deepEqual(demandes, ['Yotsuba to!', 'yotsuba']);
    SOURCES.vive.search = async ({ q }) => { demandes.push(q); return { results: [{ id: 'k', title: q }] }; };
    demandes.length = 0;
    await r('GET', '/me/migrate/candidats?source=morte&mangaId=y1');
    assert.deepEqual(demandes, ['Yotsuba to!'], 'le titre entier a suffi : pas de demande de plus');
});

test('la série déménage avec tout ce qui la suit, et ce qui manque est dit', async () => {
    const { r, M } = telephone(); remplir(r, M);
    const d = await r('POST', '/me/migrate', VERS);
    assert.equal(d.chapitresReportes, 3); assert.deepEqual([...d.chapitresAbsents], [99]); assert.equal(d.signetsPerdus, 1);
    const f = r('GET', '/me/favorites').find((x) => x.mangaId === 'v1');
    assert.equal(f.source, 'vive'); assert.equal(f.category, 'Voyage'); assert.equal(f.status, 'reading');
    assert.ok(!r('GET', '/me/favorites').some((x) => x.mangaId === 'a1'));
    assert.deepEqual(r('GET', '/me/read-chapters').v1.map((x) => x.chapterId).sort(), ['v1-1', 'v1-2', 'v1-3']);
    const p = r('GET', '/me/progress').v1; assert.equal(p.chapterId, 'v1-3'); assert.equal(p.page, 1);
    assert.equal(r('GET', '/me/bookmarks').length, 1); assert.equal(r('GET', '/me/bookmarks')[0].chapterId, 'v1-2');
    assert.equal(M._etat().notes[0].mangaId, 'v1');
    assert.deepEqual([r('GET', '/ratings/v1').mine.rating, r('GET', '/ratings/a1').mine], [9, null]);
    assert.equal(r('GET', '/me/lists')[0].items[0].id, 'v1');
    const l = await r('GET', '/me/migrate'); assert.equal(l.migrations[0].id_apres, 'v1');
});

test('annuler rend l’état d’avant, au détail près', async () => {
    const { r, M } = telephone(); const avant = remplir(r, M);
    const d = await r('POST', '/me/migrate', VERS);
    await r('POST', `/me/migrate/${d.id}/annuler`);
    assert.deepEqual(JSON.parse(JSON.stringify(M._etat())), avant);
    await assert.rejects(r('POST', `/me/migrate/${d.id}/annuler`), /introuvable/);
});

test('vers une série déjà suivie : la lecture la plus avancée gagne, et l’annulation rend les deux', async () => {
    const { r, M } = telephone(); remplir(r, M);
    r('POST', '/me/favorites', { mangaId: 'v1', title: 'Kaze', source: 'vive' });
    r('PUT', '/me/progress/v1', { chapterId: 'v1-4', chapter: 4, page: 2, source: 'vive' });
    const avant = JSON.parse(JSON.stringify(M._etat()));
    const d = await r('POST', '/me/migrate', VERS);
    assert.equal(r('GET', '/me/favorites').filter((x) => x.mangaId === 'v1').length, 1);
    assert.equal(r('GET', '/me/progress').v1.chapterId, 'v1-4');
    await r('POST', `/me/migrate/${d.id}/annuler`);
    assert.deepEqual(JSON.parse(JSON.stringify(M._etat())), avant);
});

test('une source d’arrivée muette ne change rien, et passé sept jours on ne revient plus', async () => {
    const { r, M } = telephone(); const avant = remplir(r, M);
    r('POST', '/me/favorites', { mangaId: 'q', title: 'Q', source: 'vive' });
    await assert.rejects(r('POST', '/me/migrate', { de: { source: 'vive', mangaId: 'q' }, vers: { source: 'morte', mangaId: 'x' }, conserver: TOUT }), /n’a pas répondu/);
    assert.equal(M._etat().favorites.length, avant.favorites.length + 1);
    const d = await r('POST', '/me/migrate', VERS);
    M._etat().migrations[0].at -= 8 * 86400000;
    await assert.rejects(r('POST', `/me/migrate/${d.id}/annuler`), /Passé 7 jours/);
    assert.equal((await r('GET', '/me/migrate')).migrations.length, 0);
});

test('avec un PC, c’est lui qui déménage', () => {
    const { r, M } = telephone({ hub: 'http://pc:8088' });
    assert.equal(r('GET', '/me/migrate'), M.ABSENT);
});
