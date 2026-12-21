// TST-02 : les fichiers importés (local.controller.js, 30 % de couverture)
// sont la seule route qui écrit sur le disque du hub ce qu'un utilisateur
// envoie. Éprouvée ici en HTTP, sur une base jetable, avec un dossier
// d'imports temporaire et un quota réduit à 1 Mo. Obligatoire en CI.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_imports';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-imports-'));
process.env.LOCAL_IMPORT_QUOTA_MB = '1';

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, serveur, BASE, disponible = false, A, B, idA;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_imports');
        await admin.query('CREATE DATABASE inko_test_imports CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_imports');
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
        const a = await inscrire('Lecteur'); A = a.token; idA = a.user.id;
        B = (await inscrire('Voisin')).token;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_imports'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const ZIP = (n) => Buffer.concat([Buffer.from([0x50, 0x4B, 0x03, 0x04]), Buffer.alloc(n, 7)]);
const PDF = (n) => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(n, 7)]);
const RAR = (n) => Buffer.concat([Buffer.from('Rar!\x1a\x07\x00', 'latin1'), Buffer.alloc(n, 7)]);

async function envoyer(j, nom, octets, champs = {}) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(champs)) fd.append(k, v);
    fd.append('file', new Blob([octets]), nom);
    const r = await fetch(BASE + '/library/import/local', { method: 'POST', headers: j ? { Authorization: 'Bearer ' + j } : {}, body: fd });
    let json = null; try { json = await r.json(); } catch (e) { /* vide */ }
    return { statut: r.status, json };
}
const appel = async (m, chemin, j) => {
    const r = await fetch(BASE + chemin, { method: m, headers: j ? { Authorization: 'Bearer ' + j } : {} });
    return { statut: r.status, r };
};
const fichiersDe = (id) => { try { return fs.readdirSync(path.join(process.env.INKO_UPLOADS_DIR, String(id))); } catch (e) { return []; } };

let premier;

test('sans compte : refusé', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await envoyer(null, 'a.cbz', ZIP(100))).statut, 401);
});

test('un CBZ véritable est accepté, titré d’après son nom, relu à l’identique', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const octets = ZIP(400 * 1024);
    const r = await envoyer(A, 'Mon_manga.tome.1.cbz', octets);
    assert.strictEqual(r.statut, 200, JSON.stringify(r.json));
    assert.deepStrictEqual([r.json.title, r.json.type, r.json.size], ['Mon manga tome 1', 'cbz', octets.length]);
    premier = r.json.id;
    const f = await appel('GET', `/library/local/${premier}/file`, A);
    assert.strictEqual(f.statut, 200);
    assert.ok(Buffer.from(await f.r.arrayBuffer()).equals(octets), 'les octets relus sont ceux envoyés');
    const liste = (await (await appel('GET', '/library/local', A)).r.json());
    assert.strictEqual(liste.items.length, 1);
    assert.deepStrictEqual(liste.quota, { utilise: octets.length, total: 1024 * 1024, maxFichier: 300 * 1024 * 1024 });
});

test('le fichier d’un autre compte est introuvable, en lecture comme en suppression', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await appel('GET', `/library/local/${premier}/file`, B)).statut, 404);
    assert.strictEqual((await appel('DELETE', `/library/local/${premier}`, B)).statut, 404);
    assert.strictEqual((await (await appel('GET', '/library/local', B)).r.json()).items.length, 0);
    assert.strictEqual(fichiersDe(idA).length, 1, 'le fichier est toujours là');
});

test('formats refusés : CBR, exécutable', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const cbr = await envoyer(A, 'tome.cbr', RAR(100));
    assert.strictEqual(cbr.statut, 400);
    assert.match(cbr.json.error, /CBR/);
    assert.strictEqual((await envoyer(A, 'outil.exe', Buffer.from('MZ'))).statut, 400);
});

test('un fichier déguisé est refusé sur son CONTENU, et n’est pas gardé sur le disque', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const avant = fichiersDe(idA).length;
    const pdf = await envoyer(A, 'faux.cbz', PDF(100));
    assert.strictEqual(pdf.statut, 400);
    assert.match(pdf.json.error, /contenu détecté : pdf/);
    const rar = await envoyer(A, 'faux2.cbz', RAR(100));
    assert.match(rar.json.error, /archive RAR/);
    const texte = await envoyer(A, 'faux.pdf', Buffer.from('<html>pas un pdf</html>'));
    assert.match(texte.json.error, /contenu détecté : inconnu/);
    assert.strictEqual(fichiersDe(idA).length, avant, 'aucun fichier refusé ne reste sur le disque');
});

test('vignette : une image en data-URI est gardée, une adresse distante jamais', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const image = 'data:image/png;base64,iVBORw0KGgo=';
    const ok = await envoyer(A, 'v1.cbz', ZIP(10), { cover: image });
    assert.strictEqual(ok.json.cover, image);
    const distante = await envoyer(A, 'v2.cbz', ZIP(10), { cover: 'https://traceur.exemple/pixel.png' });
    assert.strictEqual(distante.json.cover, null, 'une URL distante serait un traceur logé dans la bibliothèque');
    const html = await envoyer(A, 'v3.cbz', ZIP(10), { cover: 'data:text/html;base64,PHNjcmlwdD4=' });
    assert.strictEqual(html.json.cover, null);
});

const ecrire = async (chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: 'PUT', headers: { Authorization: 'Bearer ' + j, 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
    let json = null; try { json = await r.json(); } catch (e) { /* vide */ }
    return { statut: r.status, json };
};

test('FMT-03 : les métadonnées envoyées avec le fichier sont gardées, triées et bornées', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const r = await envoyer(A, 'm.cbz', ZIP(10), { meta: JSON.stringify({ serie: 'Berserk', numero: 3, auteurs: ['Miura'], pirate: 'x' }) });
    assert.strictEqual(r.statut, 200);
    assert.deepStrictEqual(r.json.meta, { serie: 'Berserk', numero: '3', auteurs: ['Miura'] });
    const liste = await (await appel('GET', '/library/local', A)).r.json();
    assert.deepStrictEqual(liste.items.find((x) => x.id === r.json.id).meta, r.json.meta);
});

test('FMT-05 : la fiche se corrige — titre, métadonnées, notes, couverture — et seulement par son compte', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const image = 'data:image/png;base64,iVBORw0KGgo=';
    const r = await ecrire(`/library/local/${premier}`, A, { title: ' Mon manga, tome 1 ', meta: { serie: 'Mon manga', tome: '1', notes: 'Prêté à Sam.' }, cover: image });
    assert.strictEqual(r.statut, 200, JSON.stringify(r.json));
    assert.deepStrictEqual([r.json.title, r.json.cover, r.json.meta], ['Mon manga, tome 1', image, { serie: 'Mon manga', tome: '1', notes: 'Prêté à Sam.' }]);
    // Ce qui n'est pas envoyé ne change pas ; `cover: null` retire la couverture.
    const r2 = await ecrire(`/library/local/${premier}`, A, { cover: null });
    assert.deepStrictEqual([r2.json.title, r2.json.cover, r2.json.meta.notes], ['Mon manga, tome 1', null, 'Prêté à Sam.']);
    assert.strictEqual((await ecrire(`/library/local/${premier}`, A, { title: '   ' })).statut, 400);
    assert.strictEqual((await ecrire(`/library/local/${premier}`, A, { cover: 'https://traceur.exemple/p.png' })).statut, 400);
    assert.strictEqual((await ecrire(`/library/local/${premier}`, B, { title: 'Volé' })).statut, 404);
});

test('le quota cumulé refuse l’envoi qui le dépasse, sans garder le fichier', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const avant = fichiersDe(idA).length;
    const r = await envoyer(A, 'trop.cbz', ZIP(700 * 1024));
    assert.strictEqual(r.statut, 413);
    assert.match(r.json.error, /Quota de stockage atteint/);
    assert.strictEqual(fichiersDe(idA).length, avant);
});

test('supprimer retire la ligne ET le fichier', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const avant = fichiersDe(idA).length;
    assert.strictEqual((await appel('DELETE', `/library/local/${premier}`, A)).statut, 200);
    await new Promise(r => setTimeout(r, 100));   // fs.unlink est asynchrone
    assert.strictEqual(fichiersDe(idA).length, avant - 1);
    assert.strictEqual((await appel('GET', `/library/local/${premier}/file`, A)).statut, 404);
});
