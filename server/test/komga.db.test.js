// ============================================================
// INT-10 : la bibliothèque lue par une application Komga (Mihon, Komikku).
// Les demandes sont celles de l'extension Komga de Mihon ; la source d'essai et
// les images sont fausses, le reste est éprouvé en HTTP.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_komga';
process.env.NODE_ENV = 'test';
process.env.OPDS_RAFALE_MS = '150';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-komga-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const D = require('../lib/komga-dto');
const { PNG } = require('./helpers/epub');

let pool, admin, serveur, BASE, disponible = false, id, session, jeton, demandes = [], casse = null, listesDemandees = 0;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);

const planches = {
    id: 'essai', name: 'Essai', type: 'manga', lang: 'fr', version: '1.0.0', nsfw: false,
    getManga: async (i) => ({ id: i, title: 'La mer & le vent', author: 'Une Autrice', tags: [], cover: 'https://essai.test/c.png', contentRating: i === 'adulte' ? 'erotica' : null }),
    // 60 chapitres, du dernier au premier, le 3 en double ; un seul annonce son nombre de planches.
    getChapters: async () => ({ total: 61, results: [...Array.from({ length: 60 }, (_, k) => 60 - k).flatMap((n) => [{ id: `c/${n}`, chapter: n, title: n === 2 ? 'L’orage' : null, lang: 'fr', pages: n === 1 ? 4 : undefined, publishedAt: '2026-03-0' + (1 + (n % 9)) }, ...(n === 3 ? [{ id: 'c/3bis', chapter: 3, lang: 'en' }] : [])])] }),
    getPages: async (c) => { listesDemandees++; return { pages: Array.from({ length: 4 }, (_, i) => ({ page: i + 1, url: `https://essai.test/${c}/${i}.jpg` })) }; },
    popular: async () => ({ results: [] }), latest: async () => ({ results: [] }), search: async () => ({ results: [] }),
};
const romans = {
    ...planches, id: 'romans', name: 'Romans', type: 'novel', getPages: undefined,
    getManga: async (i) => ({ id: i, title: 'Le phare', author: 'Un Auteur', tags: [], cover: null }),
    getChapters: async () => ({ results: [{ id: 'r1', chapter: 1, title: 'La lampe', lang: 'fr' }] }),
    getText: async () => ({ content: '<div><p>Il fit <em>nuit</em>.</p><script>x()</script><h2>Plus tard</h2><p>Le phare &amp; la mer.</p></div>' }),
};

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_komga; CREATE DATABASE inko_test_komga CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE inko_test_komga');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const loader = require('../extensions/loader');
        loader.get = (i) => ({ essai: planches, romans }[i] || null);
        require('../controllers/image.controller').obtenir = async (u) => {
            demandes.push(u);
            if (casse && casse.test(u)) return null;
            return /\.png$/.test(u) ? { type: 'image/png', buf: PNG } : { type: 'image/jpeg', buf: JPEG };
        };
        const app = require('express')();
        app.use(require('express').json());
        app.use('/api', require('../routes'));
        app.use(require('../middleware/errorHandler').errorHandler);
        await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
        BASE = `http://127.0.0.1:${serveur.address().port}`;
        const u = await (await fetch(BASE + '/api/auth/register', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'Liseur', email: 'liseur@exemple.test', password: 'Phrase-' + require('crypto').randomBytes(12).toString('hex') }),
        })).json();
        session = u.token; id = u.user.id;
        await pool.query(`INSERT INTO favorites (user_id, manga_id, source, title, cover, status, last_chapter, unread_count, latest_at, archived_at, perso) VALUES
            (?, 'mer/1', 'essai', 'La mer', 'https://essai.test/c.png', 'reading', 60, 57, '2026-04-01', NULL, NULL),
            (?, 'phare', 'romans', 'Le phare', NULL, 'planned', 1, 0, NULL, NULL, '{"title":"Mon phare"}'),
            (?, 'rangee', 'essai', 'Rangée', NULL, 'completed', 5, 0, NULL, NOW(), NULL),
            (?, 'adulte', 'essai', 'Adulte', NULL, NULL, 5, 0, NULL, NULL, NULL)`, [id, id, id, id]);
        await pool.query("INSERT INTO progress (user_id, manga_id, chapter_id, chapter_number, page, total_pages, source) VALUES (?, 'mer/1', 'c/2', 2, 3, 4, 'essai')", [id]);
        await pool.query("INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES (?, 'mer/1', 'c/1', 1)", [id]);
        const [l] = await pool.query("INSERT INTO lists (user_id, name) VALUES (?, 'Embruns')", [id]);
        await pool.query("INSERT INTO list_items (list_id, manga_id, source, title) VALUES (?, 'mer/1', 'essai', 'La mer')", [l.insertId]);
        jeton = (await (await fetch(BASE + '/api/me/opds', { method: 'POST', headers: { Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' }, body: '{}' })).json()).jeton;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    if (serveur) await new Promise((ok) => serveur.close(ok));
    if (pool) await pool.end();
    if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_komga'); await admin.end(); }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const demander = (chemin, { method = 'GET', corps, mdp = jeton } = {}) => fetch(BASE + '/api/komga/api' + chemin, {
    method, headers: { Authorization: 'Basic ' + Buffer.from(`Liseur:${mdp}`).toString('base64'), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined,
});
const lire = async (chemin, o) => { const r = await demander(chemin, o); assert.strictEqual(r.status, 200, chemin + ' : ' + (r.status === 200 ? '' : await r.clone().text())); return r.json(); };
const sauter = (t) => { if (!disponible) t.skip('MySQL indisponible'); return !disponible; };
const noms = (p) => p.content.map((s) => s.name);
const MER = D.coder(['essai', 'mer/1']), chap = (n) => D.coder(['essai', 'mer/1', `c/${n}`]);
const progression = async () => (await pool.query("SELECT chapter_id, page, total_pages FROM progress WHERE user_id = ? AND manga_id = 'mer/1'", [id]))[0][0];

test('les identifiants se relisent, et rien d’étranger ne passe', () => {
    assert.deepStrictEqual(D.decoder(D.coder(['a', 'b/c é']), 2), ['a', 'b/c é']);
    for (const x of ['', 'abc', '../../etc', D.coder(['a']), D.coder(['a', '']), Buffer.from('{"a":1}').toString('base64url'), Buffer.from('[1,2]').toString('base64url'), undefined]) assert.strictEqual(D.decoder(x, 2), null, String(x));
    assert.deepStrictEqual(['Les Vents', 'L’Été', 'Lame', 'Le'].map(D.cleTri), ['vents', 'ete', 'lame', 'le']);
    assert.deepStrictEqual(['ongoing', 'Terminé', 'hiatus', 'cancelled', null].map(D.parution), ['ONGOING', 'ENDED', 'HIATUS', 'ABANDONED', 'ONGOING']);
});

test('une page de résultats suit les règles de Komga', () => {
    const p = D.page([1, 2, 3, 4, 5], { page: '1', size: '2' });
    assert.deepStrictEqual([p.content, p.totalElements, p.totalPages, p.number, p.first, p.last], [[3, 4], 5, 3, 1, false, false]);
    assert.deepStrictEqual(D.page([1, 2, 3], { unpaged: 'true', size: '1' }).content, [1, 2, 3]);
    assert.deepStrictEqual([D.page([], {}).empty, D.page([], {}).last], [true, true]);
    assert.strictEqual(D.page([1], { size: 'x', page: '-3' }).content.length, 1);
    const c = { allOf: [{ readStatus: { operator: 'is', value: 'READ' } }, { anyOf: [{ libraryId: { operator: 'is', value: 'inko' } }, { libraryId: { operator: 'is', value: 'autre' } }] }, { publisher: { operator: 'is', value: 'x' } }] };
    assert.ok(D.convient(c, { readStatus: 'READ', libraryId: 'inko' }) && !D.convient(c, { readStatus: 'UNREAD', libraryId: 'inko' }));
});

test('sans le jeton, rien ; avec lui, le compte et sa bibliothèque', async (t) => {
    if (sauter(t)) return;
    assert.strictEqual((await demander('/v1/series', { mdp: 'faux' })).status, 401);
    assert.strictEqual((await fetch(BASE + '/api/komga/api/v1/series', { headers: { Authorization: 'Bearer ' + session } })).status, 401, 'la session de l’application n’ouvre pas ces adresses');
    assert.deepStrictEqual(await (await fetch(BASE + '/api/komga/api/v1/claim')).json(), { isClaimed: true });
    assert.ok((await lire('/v2/users/me')).roles.includes('PAGE_STREAMING'));
    assert.deepStrictEqual((await lire('/v1/libraries')).map((l) => [l.id, l.name]), [['inko', 'Ma bibliothèque']]);
    assert.strictEqual((await demander('/v1/libraries/autre')).status, 404);
    for (const f of ['genres', 'tags', 'publishers']) assert.deepStrictEqual(await lire('/v1/' + f), []);
    assert.strictEqual((await demander('/v1/settings')).status, 404);
});

test('les séries en images : ni roman, ni archivée, cherchées, triées, filtrées', async (t) => {
    if (sauter(t)) return;
    const s = await lire('/v1/series?search=&page=0&deleted=false');
    assert.deepStrictEqual(noms(s), ['Adulte', 'La mer'], 'par titre, sans l’article');
    const mer = s.content[1];
    assert.deepStrictEqual([mer.booksCount, mer.booksReadCount, mer.booksInProgressCount, mer.booksUnreadCount], [58, 1, 1, 56]);
    assert.strictEqual(mer.id, MER);
    assert.deepStrictEqual(noms(await lire('/v1/series?search=MÉR')), ['La mer']);
    assert.deepStrictEqual(noms(await lire('/v1/series?sort=metadata.titleSort,desc')), ['La mer', 'Adulte']);
    assert.deepStrictEqual(noms(await lire('/v1/series?read_status=IN_PROGRESS')), ['La mer']);
    assert.deepStrictEqual(noms(await lire('/v1/series?library_id=autre')), []);
    assert.deepStrictEqual(noms(await lire('/v1/series/latest?size=1')), ['La mer']);
    assert.deepStrictEqual(noms(await lire('/v1/series/list?size=5', { method: 'POST', corps: { fullTextSearch: 'mer', condition: { allOf: [{ readStatus: { operator: 'is', value: 'IN_PROGRESS' } }] } } })), ['La mer']);
    assert.strictEqual(listesDemandees + demandes.length, 0, 'parcourir ne demande rien aux sources');
    const [liste] = (await lire('/v1/collections?unpaged=true')).content;
    assert.deepStrictEqual([liste.name, liste.seriesIds], ['Embruns', [MER]]);
    assert.deepStrictEqual(noms(await lire(`/v1/collections/${liste.id}/series`)), ['La mer']);
    assert.deepStrictEqual(noms(await lire(`/v1/series?collection_id=${liste.id}`)), ['La mer']);
});

test('une série : sa fiche, sa couverture, ses chapitres dans l’ordre', async (t) => {
    if (sauter(t)) return;
    const s = await lire('/v1/series/' + MER);
    assert.deepStrictEqual([s.metadata.title, s.booksMetadata.authors, s.booksCount], ['La mer', [{ name: 'Une Autrice', role: 'writer' }], 60]);
    assert.strictEqual((await demander(`/v1/series/${MER}/thumbnail`)).headers.get('content-type'), 'image/png');
    const l = await lire(`/v1/series/${MER}/books?unpaged=true&media_status=READY&deleted=false`);
    assert.strictEqual(l.content.length, 60);
    assert.deepStrictEqual(l.content.slice(0, 3).map((b) => [b.metadata.numberSort, b.metadata.title, b.media.mediaProfile]), [[1, 'Chapitre 1', 'DIVINA'], [2, 'L’orage', 'DIVINA'], [3, 'Chapitre 3', 'DIVINA']]);
    assert.deepStrictEqual(l.content.slice(0, 3).map((b) => b.readProgress && [b.readProgress.page, b.readProgress.completed]), [[4, true], [3, false], null]);
    assert.strictEqual(l.content[0].metadata.releaseDate, '2026-03-02');
    assert.strictEqual((await lire('/v1/books/list?size=100', { method: 'POST', corps: { condition: { allOf: [{ seriesId: { operator: 'is', value: MER } }, { readStatus: { operator: 'is', value: 'READ' } }] } } })).totalElements, 1);
    assert.strictEqual((await demander('/v1/series/' + D.coder(['romans', 'phare']))).status, 404, 'un roman n’a pas de planches');
    assert.strictEqual((await demander('/v1/series/nimporte')).status, 404);
});

test('un chapitre se lit page par page, comptées à partir de 1, sans toucher à la position', async (t) => {
    if (sauter(t)) return;
    demandes = [];
    const p = await lire(`/v1/books/${chap(3)}/pages`);
    assert.deepStrictEqual(p.map((x) => [x.number, x.mediaType]), [[1, 'image/jpeg'], [2, 'image/jpeg'], [3, 'image/jpeg'], [4, 'image/jpeg']]);
    const r = await demander(`/v1/books/${chap(3)}/pages/1`);
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(JPEG));
    await (await demander(`/v1/books/${chap(3)}/pages/0?zero_based=true`)).arrayBuffer();
    assert.deepStrictEqual(demandes, ['https://essai.test/c/3/0.jpg', 'https://essai.test/c/3/0.jpg']);
    for (const n of ['0', '5', 'x']) assert.strictEqual((await demander(`/v1/books/${chap(3)}/pages/${n}`)).status, 404, n);
    const b = await lire('/v1/books/' + chap(3));
    assert.strictEqual(b.media.pagesCount, 4);
    assert.strictEqual((await lire(`/v1/books/${b.id}/next`)).metadata.numberSort, 4);
    assert.strictEqual((await demander(`/v1/books/${chap(1)}/previous`)).status, 404);
    await new Promise((ok) => setTimeout(ok, 300));
    assert.strictEqual((await progression()).chapter_id, 'c/2', 'une application Komga dit elle-même où elle en est');
});

test('la lecture revient dans Inko : une page, un chapitre fini, « lu jusqu’au 5 »', async (t) => {
    if (sauter(t)) return;
    const mettre = (n, corps) => demander(`/v1/books/${chap(n)}/read-progress`, { method: 'PATCH', corps });
    assert.strictEqual((await mettre(3, { page: 2 })).status, 204);
    assert.deepStrictEqual({ ...(await progression()) }, { chapter_id: 'c/3', page: 2, total_pages: 4 });
    assert.strictEqual((await mettre(2, { page: 4 })).status, 204);
    assert.strictEqual((await progression()).chapter_id, 'c/3', 'pas de retour en arrière');
    assert.strictEqual((await mettre(3, { completed: true })).status, 204);
    assert.strictEqual((await mettre(3, {})).status, 400);
    const suivi = `/v2/series/${MER}/read-progress/tachiyomi`;
    assert.deepStrictEqual(await lire(suivi), { booksCount: 60, booksReadCount: 3, booksUnreadCount: 57, booksInProgressCount: 0, lastReadContinuousNumberSort: 3, maxNumberSort: 60 });
    assert.strictEqual((await demander(suivi, { method: 'PUT', corps: { lastBookNumberSortRead: 5 } })).status, 204);
    assert.strictEqual((await lire(suivi)).lastReadContinuousNumberSort, 5);
    assert.strictEqual((await demander(suivi, { method: 'PUT', corps: { lastBookNumberSortRead: 2 } })).status, 204);
    assert.strictEqual((await lire(suivi)).booksReadCount, 5, 'un suivi en retard n’efface rien');
    assert.strictEqual((await demander(suivi, { method: 'PUT', corps: { lastBookNumberSortRead: 'x' } })).status, 400);
    // « Garder ma page » éteint : l'application lit, Inko ne bouge pas.
    await fetch(BASE + '/api/me/opds', { method: 'PUT', headers: { Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' }, body: '{"progression":false}' });
    assert.strictEqual((await mettre(9, { completed: true })).status, 204);
    assert.strictEqual((await lire(suivi)).booksReadCount, 5);
});

test('vingt adresses inconnues ne bloquent pas l’application ; douze jetons refusés, si', async (t) => {
    if (sauter(t)) return;
    for (let i = 0; i < 20; i++) assert.strictEqual((await demander('/v1/inconnue/' + i)).status, 404);
    await lire('/v1/libraries');
    let code;
    for (let i = 0; i < 13; i++) code = (await demander('/v1/libraries', { mdp: 'faux' + i })).status;
    assert.strictEqual(code, 429);
});
