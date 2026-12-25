// Le téléphone répond lui-même aux routes `/me/*` (assets/js/moi-local.js).
// Les pages ne savent pas qui répond : la forme doit être la même. Quatorze
// réponses sur vingt et une différaient — signets, statistiques, journal et
// notifications s'affichaient vides. On fait ici les MÊMES gestes des deux
// côtés, et l'on compare champ par champ. Base jetable, obligatoire en CI.
'use strict';
// Le serveur range une lecture au jour de Paris par défaut, le téléphone au jour
// de l'appareil. La CI vit en UTC : entre 23 h et minuit, les deux jours
// différaient et ce test échouait. Les deux côtés comptent ici dans le fuseau
// de la machine.
process.env.STATS_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
process.env.DB_NAME = 'inko_test_contrat';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, admin, serveur, BASE, disponible = false;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_contrat');
        await admin.query('CREATE DATABASE inko_test_contrat CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_contrat');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();

        const express = require('express');
        const app = express();
        app.use(express.json({ limit: '2mb' }));
        // Pas de cookie-parser : le test s'authentifie par jeton Bearer seulement.
        app.use('/api', require('../routes'));
        const { notFound, errorHandler } = require('../middleware/errorHandler');
        app.use('/api', notFound);
        app.use(errorHandler);
        await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
        BASE = `http://127.0.0.1:${serveur.address().port}/api`;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_contrat'); await admin.end(); } } catch (e) { /* rien */ }
});

async function api(methode, chemin, { jeton, corps } = {}) {
    const r = await fetch(BASE + chemin, {
        method: methode,
        headers: { 'Content-Type': 'application/json', ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}) },
        body: corps ? JSON.stringify(corps) : undefined,
    });
    let json = null;
    try { json = await r.json(); } catch (e) { /* corps vide */ }
    return { statut: r.status, json };
}

/** Le magasin du téléphone, dans un contexte nu : aucune dépendance du front ici. */
function telephone() {
    const m = new Map();
    const bac = {
        URLSearchParams, Intl, console, crypto, location: { origin: 'http://localhost' },
        localStorage: { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) },
    };
    bac.window = bac;
    const lire = (f) => fs.readFileSync(path.join(__dirname, '..', '..', 'web', f), 'utf8');
    bac.MH = { charger: async (f) => require('vm').runInContext(lire(f), bac) };
    require('vm').createContext(bac);
    require('vm').runInContext(lire('assets/js/moi-local.js'), bac);
    return bac.INKO_MOI_LOCAL;
}

const GESTES = [
    ['POST', '/me/favorites', { mangaId: 'm1', title: 'Un', source: 'mangadex' }],
    ['PUT', '/me/progress/m1', { chapterId: 'c1', chapter: '1', page: 3, totalPages: 10, source: 'mangadex' }],
    ['POST', '/me/read-chapters', { mangaId: 'm1', chapterId: 'c1', chapter: '1', source: 'mangadex' }],
    ['PUT', '/me/library/m1', { status: 'reading' }],
    ['PUT', '/ratings/m1', { rating: 7, review: 'Bien.' }],
    ['POST', '/me/notes', { mangaId: 'm1', chapterId: 'c1', chapterNum: '1', page: 1, body: 'note', mood: 'wow', couleur: 'vert' }],
    ['POST', '/me/lists', { name: 'L' }],
    ['PUT', '/me/settings', { theme: 'dark' }],
    ['POST', '/me/temps-lecture', { secondes: 60 }],
    ['PUT', '/me/dates-lecture/m1', { debut: '2026-01-02', relectures: 1 }],
    ['PUT', '/me/tomes/m1', { title: 'Un', source: 'mangadex', total: 3, poser: [{ numero: 1, prix: 7 }] }],
    ['PUT', '/me/sagas', { nom: 'S', series: ['m1'] }],
    ['POST', '/me/bookmarks', { mangaId: 'm1', chapterId: 'c1', page: 2, source: 'mangadex' }],
    ['POST', '/me/mots', { mot: 'chafouin', langue: 'fr', definition: 'Rusé.', phrase: 'Un sourire chafouin.', mangaId: 'm1', source: 'mangadex', titre: 'Un', chapterId: 'c1', chapitre: 1, du: '2020-01-01' }],
    ['POST', '/me/mots/fr/chafouin/revoir', { reponse: 'su' }],
];
const LECTURES = ['/me/favorites', '/me/progress', '/me/read-chapters', '/me/notes', '/me/notes/stats', '/me/lists', '/me/library',
    '/me/bookmarks', '/me/settings', '/me/anilist-links', '/me/events?limit=5', '/me/temps-lecture', '/me/stats',
    '/me/stats/distribution', '/me/ratings', '/me/notifications', '/me/notifications/unread', '/me/notif-prefs',
    '/me/journal/activite?jours=60', '/me/history', '/me/stats/periode?du=2020-01-01&au=2100-01-01',
    '/me/dates-lecture/m1', '/me/stats/vitesse', '/me/tomes', '/me/tomes/m1', '/me/mots', '/ratings/m1'];

/**
 * Ce que le PC donne et que le téléphone ne donne pas, ou donne autrement.
 * Un champ `null` d'un côté ne dit rien de son type ; un champ en plus au
 * téléphone ne gêne personne.
 */
function ecarts(pc, tel, ou) {
    if (pc === null || pc === undefined || tel === null) return [];
    if (Array.isArray(pc) !== Array.isArray(tel)) return [ou + ' : tableau d’un seul côté'];
    if (Array.isArray(pc)) return pc.length && tel.length ? ecarts(pc[0], tel[0], ou + '[]') : [];
    if (typeof pc !== typeof tel) return /\.id$/.test(ou) ? [] : [ou + ' : ' + typeof pc + ' / ' + typeof tel];
    if (typeof pc !== 'object') return [];
    // Le détail d'un événement dépend de son type, et deux gestes de la même
    // seconde n'ont pas d'ordre garanti : on ne compare que l'enveloppe.
    if (/metadata$/.test(ou)) return [];
    // Les jours de la carte de lecture se comptent à l’heure de Paris côté PC
    // et à l’heure du téléphone côté téléphone : entre 23 h et minuit (UTC),
    // la clé du jour diffère. Seule la forme compte.
    if (/heatmap$/.test(ou)) return [];
    return Object.keys(pc).flatMap((k) => (k in tel ? ecarts(pc[k], tel[k], ou + '.' + k) : [ou + '.' + k + ' : absent du téléphone']));
}

test('mêmes gestes, mêmes formes de réponse', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const mdp = 'Phrase-' + require('crypto').randomBytes(12).toString('hex');
    const jeton = (await api('POST', '/auth/register', { corps: { username: 'Contrat', email: 'contrat@exemple.test', password: mdp } })).json.token;
    assert.ok(jeton);
    const T = telephone();
    for (const [m, u, corps] of GESTES) {
        const r = await api(m, u, { jeton, corps });
        assert.ok(r.statut < 300, m + ' ' + u + ' → ' + r.statut);
        assert.notStrictEqual(T.repondre(m, u, corps), T.ABSENT, m + ' ' + u);
    }
    T.deposerNotification({ mangaId: 'm1', title: 'Chapitre 2', chapter: 2 });
    await pool.query("INSERT INTO notifications (user_id, type, title, body) SELECT id, 'chapter', 'Chapitre 2', '' FROM users WHERE username = 'Contrat'");
    // L'identifiant d'une liste diffère d'un côté à l'autre : chacun le sien.
    const item = { mangaId: 'm1', title: 'Un', source: 'mangadex', cover: null };
    const [{ id: listePc }] = (await api('GET', '/me/lists', { jeton })).json;
    assert.equal((await api('POST', `/me/lists/${listePc}/items`, { jeton, corps: item })).statut, 200);
    T.repondre('POST', `/me/lists/${T.repondre('GET', '/me/lists')[0].id}/items`, item);
    const trouves = [];
    for (const u of LECTURES) {
        const pc = await api('GET', u, { jeton });
        assert.strictEqual(pc.statut, 200, u);
        const tel = T.repondre('GET', u);
        assert.notStrictEqual(tel, T.ABSENT, u);
        trouves.push(...ecarts(pc.json, JSON.parse(JSON.stringify(tel)), u.split('?')[0]));
    }
    assert.deepStrictEqual(trouves, []);

    // MOB-22 : la copie du PC, relue par un téléphone neuf, rend la même bibliothèque.
    const copie = (await api('GET', '/me/export', { jeton })).json, N = telephone();
    const rendu = await N.repondre('POST', '/me/import', copie);
    assert.deepEqual([rendu.imported.favorites, rendu.imported.progress, rendu.imported.readChapters], [1, 1, 1]);
    const a = async (u, lire) => { const pc = (await api('GET', u, { jeton })).json; assert.deepEqual(JSON.parse(JSON.stringify(lire(JSON.parse(JSON.stringify(N.repondre('GET', u)))))), JSON.parse(JSON.stringify(lire(pc))), u); };
    await a('/me/favorites', (l) => l.map((f) => [f.mangaId, f.title, f.source, f.status, f.category, f.etiquettes, f.saga, f.sagaRang, f.liees]));
    await a('/me/progress', (p) => [p.m1.chapterId, p.m1.chapter, p.m1.page, p.m1.totalPages, new Date(p.m1.updatedAt).getTime()]);
    await a('/me/read-chapters', (l) => l.m1.map((x) => [x.chapterId, x.chapter]));
    await a('/me/notes', (r) => r.notes.map((n) => [n.mangaId, n.chapterId, n.page, n.body, n.mood, n.couleur, n.pinned]));
    await a('/me/bookmarks', (l) => l.map((b) => [b.mangaId, b.chapterId, b.page, b.source]));
    await a('/me/lists', (l) => l.map((x) => [x.name, x.items.map((i) => i.id)]));
    await a('/me/tomes/m1', (t) => [t.title, t.total, t.tomes.map((x) => [x.numero, x.prix])]);
    await a('/me/dates-lecture/m1', (d) => [d.debut, d.fin, d.relectures]);
    await a('/me/mots', (m) => m.mots.map((x) => [x.langue, x.mot, x.definition, x.phrase, x.chapitre, x.etape, x.du]));
    await a('/me/temps-lecture', (t) => [t.totalSecondes, t.parJour]);
    await a('/ratings/m1', (n) => n.mine);
    // Relire la même copie n'ajoute rien.
    const une = JSON.stringify(N.repondre('GET', '/me/export').donnees);
    await N.repondre('POST', '/me/import', copie);
    assert.equal(JSON.stringify(N.repondre('GET', '/me/export').donnees), une);
});
