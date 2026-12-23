// ============================================================
// CPT-15 : limites par compte, éprouvées en HTTP sur une base jetable —
// réglage par l'administrateur, quota d'imports et sources permises.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_quotas';
process.env.NODE_ENV = 'test';
process.env.LOCAL_MODE = '0';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-quotas-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, serveur, BASE, disponible = false;
const comptes = {};

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_quotas');
        await admin.query('CREATE DATABASE inko_test_quotas CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_quotas');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const express = require('express');
        const app = express();
        app.use(require('cookie-parser')());
        app.use(express.json({ limit: '2mb' }));
        app.use('/api', require('../routes'));
        const { notFound, errorHandler } = require('../middleware/errorHandler');
        app.use('/api', notFound);
        app.use(errorHandler);
        await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
        BASE = `http://127.0.0.1:${serveur.address().port}/api`;
        const mdp = () => 'Phrase-' + require('crypto').randomBytes(12).toString('hex');
        for (const nom of ['Admin', 'Lea', 'Tom']) {
            const r = await (await fetch(BASE + '/auth/register', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: nom, email: nom.toLowerCase() + '@exemple.test', password: mdp() }),
            })).json();
            comptes[nom] = { id: r.user.id, jeton: r.token };
        }
        // Deux sources factices.
        const reg = require('../extensions/loader').loadAll();
        const oeuvres = [
            { id: 'cp-1', title: 'Tous publics', contentRating: 'safe' },
            { id: 'cp-2', title: 'Suggestif', contentRating: 'suggestive' },
            { id: 'cp-3', title: 'Adulte', contentRating: 'erotica' },
        ];
        const fausse = (id, nsfw = false) => ({
            id, name: id, lang: 'fr', nsfw, version: '1.0.0', capabilities: ['popular', 'search', 'manga', 'chapters', 'pages'],
            popular: async () => ({ results: oeuvres, hasMore: false }),
            search: async () => ({ results: oeuvres, hasMore: false }),
            getManga: async (m) => ({ ...oeuvres.find((o) => o.id === m), chapters: [] }),
            getChapters: async () => [],
            getPages: async () => ({ pages: [] }),
        });
        for (const id of ['qc-a', 'qc-b']) reg.set(id, fausse(id));
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_quotas'); await admin.end(); } } catch (e) { /* rien */ }
    try { const reg = require('../extensions/loader').loadAll(); for (const id of ['qc-a', 'qc-b']) reg.delete(id); } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

async function api(methode, chemin, jeton, corps) {
    const r = await fetch(BASE + chemin, {
        method: methode,
        headers: { 'Content-Type': 'application/json', ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}) },
        body: corps ? JSON.stringify(corps) : undefined,
    });
    return { statut: r.status, corps: await r.json().catch(() => null) };
}

/** Un CBZ minimal (archive ZIP vide), de la taille voulue. */
function cbz(octets) {
    const fin = Buffer.from([0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const debut = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
    return Buffer.concat([debut, Buffer.alloc(Math.max(0, octets - debut.length - fin.length)), fin]);
}
async function importer(jeton, octets) {
    const fd = new FormData();
    fd.append('file', new Blob([cbz(octets)]), 'essai.cbz');
    const r = await fetch(BASE + '/library/import/local', { method: 'POST', headers: { Authorization: 'Bearer ' + jeton }, body: fd });
    return { statut: r.status, corps: await r.json().catch(() => null) };
}

test('réglage : réservé à l’administrateur, jamais sur un administrateur, valeurs vérifiées', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const A = comptes.Admin.jeton, L = comptes.Lea.id;
    assert.strictEqual((await api('PUT', `/admin/users/${L}/quotas`, comptes.Tom.jeton, { importsMo: 1 })).statut, 403);
    assert.strictEqual((await api('PUT', `/admin/users/${comptes.Admin.id}/quotas`, A, { importsMo: 1 })).corps.code, 'ADMIN');
    assert.strictEqual((await api('PUT', `/admin/users/${L}/quotas`, A, { importsMo: -1 })).statut, 400);
    assert.strictEqual((await api('PUT', `/admin/users/${L}/quotas`, A, { sources: [] })).corps.champ, 'sources');
    const lu = await api('GET', `/admin/users/${L}/quotas`, A);
    assert.deepStrictEqual([lu.corps.actif, lu.corps.importsMo, lu.corps.sources], [false, null, null]);
});

test('quota d’imports : propre au compte, dit dans la liste, refus au-delà', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const A = comptes.Admin.jeton, L = comptes.Lea;
    assert.strictEqual((await api('PUT', `/admin/users/${L.id}/quotas`, A, { importsMo: 1 })).statut, 200);
    const liste = await api('GET', '/library/local', L.jeton);
    assert.strictEqual(liste.corps.quota.total, 1024 * 1024);
    assert.strictEqual((await importer(L.jeton, 600 * 1024)).statut, 200);
    const refus = await importer(L.jeton, 600 * 1024);
    assert.strictEqual(refus.statut, 413);
    assert.match(refus.corps.error, /sur 1 Mo/);
    // Un autre compte garde le quota du hub.
    assert.strictEqual((await importer(comptes.Tom.jeton, 600 * 1024)).statut, 200);
    assert.strictEqual((await importer(comptes.Tom.jeton, 600 * 1024)).statut, 200);
});

test('sources permises : liste filtrée, source fermée refusée, visiteur renvoyé à la connexion', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const A = comptes.Admin.jeton, L = comptes.Lea;
    assert.strictEqual((await api('PUT', `/admin/users/${L.id}/quotas`, A, { importsMo: 1, sources: ['qc-a'] })).statut, 200);
    const sources = (await api('GET', '/sources', L.jeton)).corps.map((s) => s.id);
    assert.ok(sources.includes('qc-a') && !sources.includes('qc-b'));
    assert.strictEqual((await api('GET', '/sources/qc-a/mangas/popular', L.jeton)).statut, 200);
    const ferme = await api('GET', '/sources/qc-b/mangas/popular', L.jeton);
    assert.deepStrictEqual([ferme.statut, ferme.corps.code], [403, 'SOURCE_INTERDITE']);
    assert.match(ferme.corps.error, /pour ce compte/);
    // Les autres comptes ne sont pas touchés ; un visiteur doit se connecter.
    assert.strictEqual((await api('GET', '/sources/qc-b/mangas/popular', comptes.Tom.jeton)).statut, 200);
    assert.strictEqual((await api('GET', '/sources/qc-b/mangas/popular')).corps.code, 'COMPTE_REQUIS');
    // Retrait : tout redevient ouvert.
    assert.strictEqual((await api('DELETE', `/admin/users/${L.id}/quotas`, A)).statut, 200);
    require('../lib/quotas-comptes')._oublier();
    assert.strictEqual((await api('GET', '/sources/qc-b/mangas/popular', L.jeton)).statut, 200);
    assert.strictEqual((await api('GET', `/admin/users/${L.id}/quotas`, A)).corps.actif, false);
});

test('chapitres par jour : comptés une fois, refusés au-delà, et la journée suivante repart à zéro', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const A = comptes.Admin.jeton, L = comptes.Lea;
    const note = (chapitre, jeton = L.jeton) => api('POST', '/me/telechargements', jeton, { chapitre });
    // Sans limite : rien n'est gardé.
    assert.deepStrictEqual((await note('c1')).corps, { limite: null, faits: 0 });
    assert.strictEqual((await pool.query('SELECT COUNT(*) AS n FROM chapitres_du_jour'))[0][0].n, 0);
    assert.strictEqual((await api('PUT', `/admin/users/${L.id}/quotas`, A, { chapitresJour: -1 })).statut, 400);
    assert.strictEqual((await api('PUT', `/admin/users/${L.id}/quotas`, A, { chapitresJour: 2 })).statut, 200);
    assert.strictEqual((await api('GET', `/admin/users/${L.id}/quotas`, A)).corps.chapitresJour, 2);
    assert.deepStrictEqual((await note('c1')).corps, { limite: 2, faits: 1 });
    assert.deepStrictEqual((await note('c1')).corps, { limite: 2, faits: 1 });       // une reprise
    assert.deepStrictEqual((await note('c2')).corps, { limite: 2, faits: 2 });
    const refus = await note('c3');
    assert.deepStrictEqual([refus.statut, refus.corps.code, refus.corps.faits], [429, 'QUOTA_TELECHARGEMENTS', 2]);
    assert.match(refus.corps.error, /limite du jour est atteinte \(2\)/);
    assert.strictEqual((await note('c2')).statut, 200);                              // déjà compté : on peut le finir
    assert.deepStrictEqual((await api('GET', '/me/telechargements', L.jeton)).corps, { limite: 2, faits: 2 });
    assert.deepStrictEqual((await note('c9', comptes.Tom.jeton)).corps, { limite: null, faits: 0 });
    // Le lendemain : la veille est effacée.
    await pool.query('UPDATE chapitres_du_jour SET jour = CURDATE() - INTERVAL 1 DAY');
    assert.deepStrictEqual((await note('c3')).corps, { limite: 2, faits: 1 });
    assert.strictEqual((await pool.query('SELECT COUNT(*) AS n FROM chapitres_du_jour'))[0][0].n, 1);
    // Trois demandes au même instant ne passent pas à trois.
    await pool.query('DELETE FROM chapitres_du_jour');
    const lot = await Promise.all(['x', 'y', 'z'].map((c) => note(c)));
    assert.ok(lot.filter((r) => r.statut === 200).length <= 2);
    // 0 : aucun téléchargement, et la phrase le dit.
    await api('PUT', `/admin/users/${L.id}/quotas`, A, { chapitresJour: 0 });
    assert.match((await note('c4')).corps.error, /ne peut pas télécharger/);
    await api('DELETE', `/admin/users/${L.id}/quotas`, A);
    assert.strictEqual((await note('c4')).statut, 200);
});
