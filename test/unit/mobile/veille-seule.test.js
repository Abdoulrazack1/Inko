'use strict';
// MOB-28 : le téléphone cherche lui-même les nouveaux chapitres. Ses sources
// sont imitées ; les règles sont celles du hub.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const lire = (f) => fs.readFileSync(path.join(__dirname, '../../../web/assets/js', f), 'utf8');
const ch = (n, jours = 0) => ({ id: 'c' + n, chapter: n, title: null, publishedAt: new Date(Date.now() - jours * 86400e3).toISOString() });

/** Le magasin du téléphone, ses sources, et une horloge qui n'attend pas. */
function monde(series, { favorites, ...reste } = {}) {
    const garde = new Map(), demandes = [];
    const etat = { favorites: favorites || Object.keys(series).map((id) => ({ mangaId: id, title: id.toUpperCase(), source: 'mangadex', lastChapter: 5 })),
        library: {}, readChapters: {}, progress: {}, notifications: [], notifWatch: {}, notifPrefs: { everyHours: 4 }, ...reste };
    let ecritures = 0;
    const w = {
        URLSearchParams, Date, console, Promise, clearTimeout, navigator: { onLine: true }, addEventListener() {},
        setTimeout: (f, ms) => (ms >= 5000 ? 0 : setTimeout(f, 0)),
        localStorage: { getItem: (k) => garde.get(k) ?? null, setItem: (k, v) => garde.set(k, String(v)) },
        INKO_MOI_LOCAL: { _etat: () => etat, _ecrire: () => { ecritures++; },
            deposerNotification: (n) => { if (etat.notifications.some((x) => x._cle === n.cle)) return false; etat.notifications.unshift({ _cle: n.cle, ...n }); return true; } },
        INKO_SOURCES_EMBARQUEES: { repondre: async (chemin) => {
            const id = decodeURIComponent(/mangas\/([^/]+)\//.exec(chemin)[1]);
            demandes.push(id);
            const r = series[id];
            if (r instanceof Error) throw r;
            return r && { results: r };
        } },
    };
    w.window = w;
    vm.createContext(w);
    vm.runInContext(lire('nouveautes-regles.js'), w); vm.runInContext(lire('veille-seule.js'), w);
    const V = w.InkoVeilleSeule;
    const scan = async (corps = {}) => { let j = await V.repondre('POST', 'scan', new URLSearchParams(), corps); while (j.etat === 'en_cours') j = await V.repondre('GET', 'scan', new URLSearchParams()); return JSON.parse(JSON.stringify(j)); };
    return { V, etat, scan, demandes, garde, w, get ecritures() { return ecritures; } };
}

test('un chapitre sorti se compte, s’annonce une fois, et mène au premier non lu', async () => {
    // MangaDex rend le premier chapitre d'abord : l'ordre reçu ne compte pas.
    const m = monde({ a: [ch(5), ch(6), ch(7), ch(8)] }, { progress: { a: { chapter: 6 } } });
    const r = await m.scan({ force: true });
    assert.deepEqual([r.updates[0].unreadCount, r.updates[0].hasNew, r.updates[0].resume.chapter], [2, true, 7]);
    assert.deepEqual([m.etat.favorites[0].lastChapter, m.etat.favorites[0].unreadCount], [8, 2]);
    assert.equal(m.etat.notifications.length, 1);
    assert.match(m.etat.notifications[0].link, /^\/chapitre\.html\?manga=a&chapter=c7&source=mangadex$/);
    m.etat.favorites[0].checkedAt = null; m.etat.favorites[0].lastChapter = 5;
    await m.scan({ force: true });
    assert.equal(m.etat.notifications.length, 1, 'le même chapitre ne s’annonce pas deux fois');
    assert.ok(m.ecritures > 0);
});

test('la première vérification compte sans annoncer ; terminées, archivées et sourdine sont respectées', async () => {
    const m = monde({ neuve: [ch(9)], finie: [ch(9)], rangee: [ch(9)], muette: [ch(9)] }, {
        favorites: [{ mangaId: 'neuve', title: 'Neuve', source: 'mangadex' }, { mangaId: 'finie', source: 'mangadex', lastChapter: 5 },
            { mangaId: 'rangee', source: 'mangadex', lastChapter: 5, archivedAt: 'hier' }, { mangaId: 'muette', source: 'mangadex', lastChapter: 5 }],
        library: { finie: { status: 'completed' } }, notifWatch: { muette: false } });
    await m.scan({ force: true });
    assert.deepEqual(m.demandes.sort(), ['muette', 'neuve']);
    assert.equal(m.etat.notifications.length, 0);
    assert.equal(m.etat.favorites[0].unreadCount, 1);
});

test('au-delà de cinq séries, une seule annonce résume le reste', async () => {
    const series = Object.fromEntries('abcdefgh'.split('').map((x) => [x, [ch(6), ch(5)]]));
    const m = monde(series);
    await m.scan({ force: true });
    assert.equal(m.etat.notifications.filter((n) => n.type === 'new_chapter').length, 5);
    const [resume, ...rien] = m.etat.notifications.filter((n) => n.type === 'new_chapter_resume');
    assert.match(resume.title, /^3 autres séries/);
    assert.equal(rien.length, 0);
});

test('une source en panne se dit, les autres continuent, et une série liée prend le relais', async () => {
    const m = monde({ a: new Error('Le site est injoignable pour l’instant.'), b: [ch(6)], c: new Error('non'), d: [ch(7)] }, {
        favorites: [{ mangaId: 'a', source: 'x' }, { mangaId: 'b', source: 'y', lastChapter: 5 }, { mangaId: 'c', source: 'x', lastChapter: 5, liees: [{ source: 'y', id: 'd' }] }, { mangaId: 'sans', source: 'pc' }] });
    const r = await m.scan({ force: true });
    assert.deepEqual(r.failures.map((f) => [f.mangaId, f.error]).sort(), [['a', 'Le site est injoignable pour l’instant.'], ['sans', 'Cette source demande un PC.']]);
    assert.equal(r.updates.find((u) => u.mangaId === 'c').latest.id, '@y~c7');
});

test('de lui-même : seulement ce qui est dû, et une vérification interrompue reprend où elle en était', async () => {
    const m = monde({ vue: [ch(6)], due: [ch(6)] });
    m.etat.favorites[0].checkedAt = new Date(Date.now() - 3600e3).toISOString();
    await m.V.passer();
    assert.deepEqual(m.demandes, ['due']);
    assert.ok(+m.garde.get('inko_veille_quand') > Date.now() + 3.9 * 3600e3);
    assert.equal(m.V.passer(), null, 'plus rien à voir');
    m.etat.notifPrefs.everyHours = 0; m.etat.favorites[0].checkedAt = null;
    assert.equal(m.V.passer(), null, '« jamais »');
});

test('une vérification demandée remplace celle qui tournait en silence, et s’arrête quand on veut', async () => {
    const m = monde({ a: [ch(6)], b: [ch(6)], muette: [ch(6)] }, { notifWatch: { muette: false } });
    m.V.passer();
    const r = await m.scan({ force: true });
    assert.ok(m.demandes.includes('muette'), 'à la demande, la sourdine ne compte pas');
    assert.equal(r.etat, 'fini');
    for (const f of m.etat.favorites) f.checkedAt = null;
    await m.V.repondre('POST', 'scan', new URLSearchParams(), { force: true });
    await m.V.repondre('DELETE', 'scan', new URLSearchParams());
    const j = await m.V.repondre('GET', 'scan', new URLSearchParams());
    assert.ok(j.annule);
});
