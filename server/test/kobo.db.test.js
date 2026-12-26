// ============================================================
// INT-05 : la synchronisation d'une liseuse Kobo, éprouvée en HTTP sur une base
// jetable — comme la liseuse la demanderait.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_kobo';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-kobo-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, serveur, BASE, disponible = false, A, B;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_kobo');
        await admin.query('CREATE DATABASE inko_test_kobo CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_kobo');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const express = require('express');
        const app = express();
        app.use(express.json({ limit: '2mb' }));
        app.use('/api', require('../routes'));
        const { notFound, errorHandler } = require('../middleware/errorHandler');
        app.use('/api', notFound);
        app.use(errorHandler);
        await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
        BASE = `http://127.0.0.1:${serveur.address().port}/api`;
        const mdp = () => 'Phrase-' + require('crypto').randomBytes(12).toString('hex');
        const inscrire = async (u) => (await (await fetch(BASE + '/auth/register', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: u, email: u.toLowerCase() + '@exemple.test', password: mdp() }),
        })).json());
        const a = await inscrire('Liseur'); A = a.token;
        B = (await inscrire('Voisine')).token;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_kobo'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const { fabriquerZip } = require('./helpers/zip');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const page = (t) => `<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>${t}</h1><p>Un paragraphe de ${t}.</p></body></html>`;
const epub = (titre) => fabriquerZip([
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/livre.opf"/></rootfiles></container>'],
    ['OEBPS/livre.opf', `<package xmlns:dc="x"><metadata><dc:title>${titre}</dc:title><dc:creator>Colette</dc:creator><dc:language>fr</dc:language><meta name="cover" content="couv"/></metadata>
      <manifest><item id="couv" href="couv.png" media-type="image/png"/>${[1, 2, 3, 4].map((i) => `<item id="c${i}" href="texte/c${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest>
      <spine>${[1, 2, 3, 4].map((i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`],
    ['OEBPS/couv.png', PNG], ...[1, 2, 3, 4].map((i) => [`OEBPS/texte/c${i}.xhtml`, page('Chapitre ' + i)]),
]);

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { Authorization: 'Bearer ' + j, ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    return { statut: r.status, json: await r.json().catch(() => null) };
};
async function importer(j, titre) {
    const fd = new FormData();
    fd.append('title', titre);
    fd.append('meta', JSON.stringify({ auteurs: ['Colette'], serie: 'Claudine', tome: '1' }));
    fd.append('file', new Blob([epub(titre)]), titre + '.epub');
    return (await fetch(BASE + '/library/import/local', { method: 'POST', headers: { Authorization: 'Bearer ' + j }, body: fd })).json();
}
// La liseuse : son adresse, et le jeton de synchronisation de la fois d'avant.
function liseuse(chemin) {
    const racine = BASE.replace(/\/api$/, '') + chemin, l = { racine, jeton: null };
    l.demande = async (m, c, corps) => {
        const r = await fetch(c.startsWith('http') ? c : racine + c, { method: m, headers: { ...(l.jeton ? { 'x-kobo-synctoken': l.jeton } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
        return { statut: r.status, r, json: await r.clone().json().catch(() => null) };
    };
    l.synchro = async ({ perdue = false } = {}) => {
        const r = await l.demande('GET', '/v1/library/sync');
        assert.strictEqual(r.statut, 200);
        if (!perdue) l.jeton = r.r.headers.get('x-kobo-synctoken');
        return r.json;
    };
    return l;
}
const etat = (source, pct, le) => ({ ReadingStates: [{ LastModified: le, CurrentBookmark: { LastModified: le, ProgressPercent: pct, Location: { Source: source, Type: 'KoboSpan', Value: 'kobo.3.1' } }, StatusInfo: { Status: 'Reading' } }] });

let K1, idK1, livre, uuid;

test('chaque liseuse a son adresse, et rien ne s’ouvre sans elle', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await app('POST', '/me/kobo', A, { nom: 'Libra' });
    assert.strictEqual(r.statut, 201);
    K1 = liseuse(r.json.chemin); idK1 = r.json.id;
    const l = (await app('GET', '/me/kobo', A)).json.liseuses;
    assert.deepStrictEqual(l.map((x) => [x.nom, x.vueLe]), [['Libra', null]]);
    assert.ok(!JSON.stringify(l).includes(r.json.chemin.split('/').pop()), 'le jeton ne se relit pas');
    assert.strictEqual((await fetch(BASE + '/kobo/' + 'a'.repeat(48) + '/v1/library/sync')).status, 401);
    assert.strictEqual((await fetch(BASE + '/kobo/x/v1/initialization')).status, 401);
    assert.strictEqual((await app('DELETE', '/me/kobo/' + idK1, B)).statut, 404, 'celle d’un autre');
});

test('au démarrage, toutes les adresses rendues sont celles d’Inko, port compris', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await K1.demande('GET', '/v1/initialization');
    assert.strictEqual(r.r.headers.get('x-kobo-apitoken'), 'e30=');
    assert.strictEqual(r.json.Resources.library_sync, K1.racine + '/v1/library/sync');
    const { _baseDe } = require('../controllers/kobo.controller');
    const req = (headers) => ({ headers, protocol: 'http', params: { jeton: 'j' }, socket: { localPort: 3001 } });
    assert.strictEqual(_baseDe(req({ host: '192.168.1.4' })), 'http://192.168.1.4:3001/api/kobo/j', 'une Kobo oublie le port');
    assert.strictEqual(_baseDe(req({ host: 'interne:3001', 'x-forwarded-host': 'lire.exemple.test' })), 'http://lire.exemple.test/api/kobo/j');
    assert.strictEqual(_baseDe(req({ host: 'x/"><b>' })), 'http://127.0.0.1:3001/api/kobo/j');
    const j = await K1.demande('POST', '/v1/auth/device', { UserKey: 'cle' });
    assert.deepStrictEqual([j.json.TokenType, j.json.UserKey], ['Bearer', 'cle']);
    assert.deepStrictEqual((await K1.demande('GET', '/v1/products/featured')).json, {}, 'la boutique répond vide');
});

test('les EPUB arrivent, avec leur fiche, leur couverture et leur fichier', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    livre = (await importer(A, 'Claudine à l’école')).id;
    assert.ok(livre);
    await importer(B, 'Le livre de la voisine');
    const l = await K1.synchro();
    assert.strictEqual(l.length, 1);
    const n = l[0].NewEntitlement;
    uuid = n.BookEntitlement.Id;
    assert.deepStrictEqual([n.BookMetadata.Title, n.BookMetadata.Contributors[0], n.BookMetadata.Series.Name], ['Claudine à l’école', 'Colette', 'Claudine']);
    assert.strictEqual(n.ReadingState.StatusInfo.Status, 'ReadyToRead');
    const f = await K1.demande('GET', n.BookMetadata.DownloadUrls[0].Url);
    assert.strictEqual(f.statut, 200);
    assert.deepStrictEqual(Buffer.from(await f.r.arrayBuffer()), epub('Claudine à l’école'));
    const c = await K1.demande('GET', `/couverture/${uuid}/355/530/false/image.jpg`);
    assert.strictEqual(c.r.headers.get('content-type'), 'image/png');
    assert.deepStrictEqual(await K1.synchro(), [], 'rien de neuf');
});

test('la page lue sur la Kobo arrive dans Inko et chez KOReader, et l’inverse', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const le = new Date(Date.now() - 60000).toISOString();
    const r = await K1.demande('PUT', `/v1/library/${uuid}/state`, etat('OEBPS/texte/c3.xhtml', 55, le));
    assert.strictEqual(r.json.RequestResult, 'Success');
    const p = (await app('GET', `/library/local/${livre}/koreader`, A)).json;
    assert.deepStrictEqual([p.appareil, p.position.chapter], ['Kobo', 2]);
    assert.deepStrictEqual(await K1.synchro(), [], 'sa propre page ne lui revient pas');
    // Un état plus vieux ne ramène pas en arrière.
    await K1.demande('PUT', `/v1/library/${uuid}/state`, etat('OEBPS/texte/c1.xhtml', 5, new Date(Date.now() - 3600000).toISOString()));
    assert.strictEqual((await app('GET', `/library/local/${livre}/koreader`, A)).json.position.chapter, 2);
    await app('PUT', '/me/settings', A, { localReaderProgress: { [livre]: { mode: 'epub', chapter: 3, total: 4, at: Date.now() } } });
    const [e] = await K1.synchro();
    assert.strictEqual(e.ChangedReadingState.ReadingState.CurrentBookmark.Location.Source, 'OEBPS/texte/c4.xhtml');
    assert.deepStrictEqual(await K1.synchro(), []);
});

test('un envoi perdu repart, un titre corrigé suit, un livre retiré s’efface', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const deux = (await importer(A, 'Chéri')).id;
    assert.strictEqual((await K1.synchro({ perdue: true })).length, 1);
    assert.strictEqual((await K1.synchro())[0].NewEntitlement.BookMetadata.Title, 'Chéri', 'le Wi-Fi a coupé : il repart');
    await pool.query('UPDATE local_imports SET title = ? WHERE id = ?', ['Chéri (1920)', deux]);
    assert.strictEqual((await K1.synchro())[0].ChangedEntitlement.BookMetadata.Title, 'Chéri (1920)');
    await pool.query('DELETE FROM local_imports WHERE id = ?', [deux]);
    assert.strictEqual((await K1.synchro())[0].ChangedEntitlement.BookEntitlement.IsRemoved, true);
    assert.deepStrictEqual(await K1.synchro(), []);
});

test('effacé sur la liseuse, il n’y revient pas et reste dans Inko', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await K1.demande('DELETE', '/v1/library/' + uuid)).statut, 204);
    assert.deepStrictEqual(await K1.synchro(), []);
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM local_imports WHERE id = ?', [livre]);
    assert.strictEqual(n, 1);
    K1.jeton = null;
    assert.strictEqual((await K1.synchro()).length, 1, 'remise à zéro : tout repart');
});

test('une liseuse retirée ne reçoit plus rien, et cinq au plus', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await app('DELETE', '/me/kobo/' + idK1, A)).statut, 200);
    assert.strictEqual((await K1.demande('GET', '/v1/library/sync')).statut, 401);
    const s = [];
    for (let i = 0; i < 6; i++) s.push((await app('POST', '/me/kobo', A, {})).statut);
    assert.deepStrictEqual(s, [201, 201, 201, 201, 201, 409]);
});
