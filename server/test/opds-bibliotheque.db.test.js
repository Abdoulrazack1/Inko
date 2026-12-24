// ============================================================
// INT-01 : la bibliothèque lue depuis une liseuse, en OPDS 1.2 et 2.0.
// Deux sources d'essai (planches et texte) remplacent les vraies ; les images
// viennent d'une fausse porte, le reste est éprouvé en HTTP.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_opds_biblio';
process.env.NODE_ENV = 'test';
process.env.OPDS_RAFALE_MS = '150';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-opdsb-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const cheerio = require('cheerio');
const lectureZip = require('../lib/zip-lecture');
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
        await admin.query('DROP DATABASE IF EXISTS inko_test_opds_biblio; CREATE DATABASE inko_test_opds_biblio CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE inko_test_opds_biblio');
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
    if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_opds_biblio'); await admin.end(); }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const demander = (chemin, options = {}) => fetch(BASE + chemin, { ...options, headers: { Authorization: 'Basic ' + Buffer.from(`Liseur:${jeton}`).toString('base64') } });
/** Un rayon 1.2, lu comme du XML : une faute de syntaxe donnerait une liste vide. */
async function rayon(chemin) {
    const r = await demander(chemin);
    assert.strictEqual(r.status, 200, chemin + ' : ' + (r.status === 200 ? '' : await r.clone().text()));
    const $ = cheerio.load(await r.text(), { xml: true });
    const entrees = $('entry').toArray().map((n) => ({
        titre: $(n).children('title').text(), resume: $(n).children('content').text(),
        liens: $(n).children('link').toArray().map((l) => ({ ...l.attribs })),
        lien: (rel) => $(n).children('link').toArray().map((l) => l.attribs).find((l) => l.rel.includes(rel)),
    }));
    return { $, entrees, type: r.headers.get('content-type'), titres: entrees.map((x) => x.titre) };
}
const lien = (r, rel) => r.$('feed > link').toArray().map((l) => l.attribs).find((l) => l.rel === rel);
const sauter = (t) => { if (!disponible) t.skip('MySQL indisponible'); return !disponible; };
const attendre = async (fn) => { for (let i = 0; i < 60; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return null; };
const progression = async () => (await pool.query("SELECT chapter_id, page, total_pages FROM progress WHERE user_id = ? AND manga_id = 'mer/1'", [id]))[0][0];

test('l’accueil mène aux rayons, sans rien demander aux sources', async (t) => {
    if (sauter(t)) return;
    const r = await rayon('/api/opds');
    assert.deepStrictEqual(r.titres, ['À reprendre', 'Nouveautés', 'Ma bibliothèque', 'Mes listes', 'Mes fichiers']);
    assert.match(r.type, /kind=navigation/);
    assert.strictEqual(r.entrees[2].resume, '3 séries', 'une série archivée ne revient pas ici');
    const biblio = await rayon(r.entrees[2].liens[0].href);
    assert.deepStrictEqual(biblio.titres, ['Adulte', 'La mer', 'Mon phare'], 'le titre choisi par le lecteur l’emporte');
    assert.strictEqual(biblio.entrees[1].resume, 'En cours · lu jusqu’au 2 · 57 à lire');
    assert.strictEqual(biblio.$('opensearch\\:totalResults').text(), '3');
    const facettes = biblio.$('feed > link[rel="http://opds-spec.org/facet"]').toArray().map((l) => l.attribs);
    const enCours = facettes.find((f) => f.title === 'En cours');
    assert.deepStrictEqual((await rayon(enCours.href)).titres, ['La mer']);
    assert.deepStrictEqual((await rayon('/api/opds/rayon/nouveautes')).entrees.map((x) => x.resume), ['57 chapitres à lire, jusqu’au 60']);
    const listes = await rayon('/api/opds/rayon/listes');
    assert.deepStrictEqual((await rayon(listes.entrees[0].liens[0].href)).titres, ['La mer']);
    assert.strictEqual(listesDemandees + demandes.length, 0);
    assert.strictEqual((await demander('/api/opds/rayon/constructor')).status, 404);
});

test('une série : ses chapitres dans l’ordre, un par numéro, et la reprise en tête', async (t) => {
    if (sauter(t)) return;
    const s = await rayon((await rayon('/api/opds/rayon/bibliotheque')).entrees[1].liens[0].href);
    assert.deepStrictEqual(s.titres.slice(0, 4), ['Reprendre : Chapitre 2', '✓ La mer · Chapitre 1', 'La mer · Chapitre 2', 'La mer · Chapitre 3']);
    assert.strictEqual(s.entrees[0].resume, 'Page 3 sur 4');
    assert.strictEqual(s.entrees.length, 51);
    assert.strictEqual(s.$('opensearch\\:totalResults').text(), '60', 'le doublon du chapitre 3 n’est pas compté');
    // Le nombre de planches est connu : lecture directe. Sinon, un dossier à ouvrir.
    assert.strictEqual(s.entrees[1].lien('opds-pse')['pse:count'], '4');
    assert.strictEqual(s.entrees[2].lien('opds-pse'), undefined);
    const suite = await rayon(lien(s, 'next').href);
    assert.strictEqual(suite.titres.at(-1), 'La mer · Chapitre 60');
    assert.ok(lien(suite, 'previous') && !lien(suite, 'next'));
    const envers = s.$('feed > link[title="Du dernier au premier"]').attr('href');
    assert.strictEqual((await rayon(envers)).titres[1], 'La mer · Chapitre 60');
});

test('un chapitre se lit planche par planche, et la lecture suit', async (t) => {
    if (sauter(t)) return;
    listesDemandees = 0;
    const s = await rayon('/api/opds/serie/essai/mer%2F1');
    const c = await rayon(s.entrees[0].liens[0].href);
    assert.deepStrictEqual(c.titres, ['La mer · Chapitre 2', 'Suivant : Chapitre 3', 'Précédent : Chapitre 1']);
    const flux = c.entrees[0].lien('opds-pse');
    assert.deepStrictEqual([flux['pse:count'], flux['pse:lastRead'], flux.type], ['4', '3', 'image/jpeg']);
    const planche = (n) => demander(flux.href.replace('{pageNumber}', n).replace('{maxWidth}', 800));
    const r = await planche(0);
    assert.strictEqual(r.headers.get('content-type'), 'image/jpeg');
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(JPEG));
    assert.strictEqual(demandes.at(-1), 'https://essai.test/c/2/0.jpg', 'les pages sont comptées à partir de 0');
    assert.strictEqual((await planche(4)).status, 404);
    await new Promise((ok) => setTimeout(ok, 400));
    assert.strictEqual((await progression()).page, 3, 'revenir au début ne fait pas reculer');

    // Une liseuse qui charge tout d'avance : c'est la première page demandée qui compte.
    const autre = (await rayon(c.entrees[1].liens[0].href)).entrees[0].lien('opds-pse').href;
    await Promise.all([0, 1, 2, 3].map((n) => demander(autre.replace('{pageNumber}', n))));
    const p = await attendre(async () => { const v = await progression(); return v.chapter_id === 'c/3' && v; });
    assert.ok(p, 'le chapitre 3 est devenu le chapitre en cours');
    assert.ok(p.page < 4 || p.total_pages === 4);
    const lus = async () => (await pool.query("SELECT chapter_id FROM read_chapters WHERE user_id = ? AND chapter_id = 'c/3'", [id]))[0].length;
    if (p.page < 4) assert.strictEqual(await lus(), 0, 'chargé d’avance n’est pas lu');
    // La dernière page, seule : le chapitre est fini.
    await demander(autre.replace('{pageNumber}', 3));
    assert.ok(await attendre(lus), 'la dernière page marque le chapitre lu');
    const [[a]] = await pool.query("SELECT appareil_nom FROM progress_devices WHERE user_id = ? AND manga_id = 'mer/1'", [id]);
    assert.strictEqual(a.appareil_nom, 'Liseuse');
    assert.strictEqual(listesDemandees, 2, 'la liste des planches est demandée une fois par chapitre, pas une fois par page');
    assert.match((await rayon('/api/opds/serie/essai/mer%2F1')).titres[0], /^Continuer : Chapitre 4$/);
});

test('on peut refuser que la liseuse fasse avancer la lecture', async (t) => {
    if (sauter(t)) return;
    const regler = (progression) => fetch(BASE + '/api/me/opds', { method: 'PUT', headers: { Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' }, body: JSON.stringify({ progression }) });
    assert.strictEqual((await regler(false)).status, 200);
    await demander('/api/opds/page/essai/mer%2F1/c%2F9?page=1');
    await new Promise((ok) => setTimeout(ok, 500));
    assert.strictEqual((await progression()).chapter_id, 'c/3');
    assert.strictEqual((await regler('oui')).status, 400);
    await regler(true);
});

test('le CBZ d’un chapitre : une vraie archive, avec sa fiche ; interrompue si une planche manque', async (t) => {
    if (sauter(t)) return;
    const r = await demander('/api/opds/cbz/essai/mer%2F1/c%2F2');
    assert.strictEqual(r.headers.get('content-type'), 'application/vnd.comicbook+zip');
    assert.match(r.headers.get('content-disposition'), /filename\*=UTF-8''La%20mer%20%C2%B7%20Chapitre%202\.cbz/);
    const f = path.join(process.env.INKO_UPLOADS_DIR, 'essai.cbz');
    fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
    const entrees = lectureZip.entrees(f);
    assert.deepStrictEqual(entrees.map((x) => x.nom), ['001.jpg', '002.jpg', '003.jpg', '004.jpg', 'ComicInfo.xml']);
    assert.ok(lectureZip.lire(f, entrees[3]).equals(JPEG));
    const fiche = lectureZip.lire(f, entrees[4]).toString();
    for (const x of ['<Title>L’orage</Title>', '<Series>La mer</Series>', '<Number>2</Number>', '<Writer>Une Autrice</Writer>', '<PageCount>4</PageCount>']) assert.ok(fiche.includes(x), x);
    casse = /\/0\.jpg$/;
    const muette = await demander('/api/opds/cbz/essai/mer%2F1/c%2F5');
    assert.strictEqual(muette.status, 502);
    assert.match(await muette.text(), /ne donne pas les pages/);
    casse = /\/2\.jpg$/;
    await assert.rejects(async () => { await (await demander('/api/opds/cbz/essai/mer%2F1/c%2F6')).arrayBuffer(); }, 'un fichier incomplet ne doit pas passer pour un bon');
    casse = null;
});

test('un roman part en EPUB lisible, sans script', async (t) => {
    if (sauter(t)) return;
    const s = await rayon('/api/opds/serie/romans/phare');
    assert.deepStrictEqual(s.titres, ['Mon phare · Chapitre 1']);
    const l = s.entrees[0].lien('acquisition');
    assert.strictEqual(l.type, 'application/epub+zip');
    const r = await demander(l.href), f = path.join(process.env.INKO_UPLOADS_DIR, 'essai.epub');
    assert.strictEqual(r.status, 200);
    fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
    const entrees = lectureZip.entrees(f), lire = (n) => lectureZip.lire(f, entrees.find((x) => x.nom === n)).toString();
    assert.deepStrictEqual([entrees[0].nom, entrees[0].methode], ['mimetype', 0]);
    assert.match(lire('OEBPS/partie-1.xhtml'), /<p>Il fit <em>nuit<\/em>\.<\/p>/);
    assert.ok(!lire('OEBPS/partie-1.xhtml').includes('script'));
    assert.match(lire('OEBPS/sommaire.xhtml'), /<a href="partie-2\.xhtml">Plus tard<\/a>/);
    assert.match(lire('OEBPS/livre.opf'), /<dc:creator>Un Auteur<\/dc:creator>/);
    assert.strictEqual((await demander('/api/opds/epub/essai/mer%2F1/c%2F2')).status, 404);
});

test('OPDS 2.0 : les mêmes rayons en JSON, un manifeste par chapitre, et l’invite de connexion', async (t) => {
    if (sauter(t)) return;
    const sans = await fetch(BASE + '/api/opds/v2');
    assert.strictEqual(sans.status, 401);
    assert.match(sans.headers.get('content-type'), /application\/opds-authentication\+json/);
    assert.strictEqual((await sans.json()).authentication[0].type, 'http://opds-spec.org/auth/basic');
    const lire = async (u) => { const r = await demander(u); assert.strictEqual(r.status, 200, u); return r.json(); };
    const racine = await lire('/api/opds/v2');
    assert.ok(racine.metadata.title && racine.links.some((l) => l.rel === 'self') && racine.links.some((l) => l.rel === 'search' && l.templated));
    assert.deepStrictEqual(racine.navigation.map((n) => n.title), ['À reprendre', 'Nouveautés', 'Ma bibliothèque', 'Mes listes', 'Mes fichiers']);
    const biblio = await lire(racine.navigation[2].href);
    assert.strictEqual(biblio.metadata.numberOfItems, 3);
    assert.deepStrictEqual(biblio.facets.map((f) => f.metadata.title), ['Statut', 'Ordre']);
    const s = await lire(biblio.navigation[1].href);
    const un = s.publications[0];
    assert.strictEqual(un.metadata.belongsTo.series.position, 1);
    assert.strictEqual(un.metadata.numberOfPages, 4);
    const m = await lire(un.links.find((l) => l.type === 'application/divina+json').href);
    assert.strictEqual(m.readingOrder.length, 4);
    assert.strictEqual((await demander(m.readingOrder[3].href)).status, 200);
    const vide = await lire('/api/opds/v2/rayon/recherche?query=zzzz');
    assert.deepStrictEqual(vide.navigation, [], 'une liste vide, pas un rayon sans liste');
});

test('chercher : par le gabarit annoncé, dans les séries et leurs titres choisis', async (t) => {
    if (sauter(t)) return;
    const d = await (await demander('/api/opds/recherche.xml')).text();
    const gabarit = cheerio.load(d, { xml: true })('Url').attr('template');
    assert.deepStrictEqual((await rayon(gabarit.replace('{searchTerms}', 'phare'))).titres, ['Mon phare']);
    assert.deepStrictEqual((await rayon(gabarit.replace('{searchTerms}', '%25'))).titres, [], '« % » se cherche tel quel');
});

test('couverture : celle gardée, sinon celle de la source ; un profil enfant garde ses limites', async (t) => {
    if (sauter(t)) return;
    const c = await demander('/api/opds/couverture/essai/mer%2F1');
    assert.deepStrictEqual([c.status, c.headers.get('content-type')], [200, 'image/png']);
    assert.strictEqual((await demander('/api/opds/couverture/romans/phare')).status, 404);
    await pool.query("INSERT INTO controle_parental (user_id, classification, sources, code_hash) VALUES (?, 'enfant', '[\"essai\"]', 'x')", [id]);
    require('../lib/controle-parental').oublier(id);
    assert.deepStrictEqual((await rayon('/api/opds/rayon/bibliotheque')).titres, ['Adulte', 'La mer'], 'une source fermée disparaît');
    const refus = await demander('/api/opds/serie/essai/adulte');
    assert.strictEqual(refus.status, 403);
    assert.match(await refus.text(), /pas ouverte sur ce profil/);
    assert.strictEqual((await demander('/api/opds/page/romans/phare/r1?page=0')).status, 403);
    assert.strictEqual((await demander('/api/opds/page/essai/adulte/c%2F1?page=0')).status, 403, 'une planche non plus, même avec son adresse');
});
