// ============================================================
// FMT-02 : un dossier du hub suivi sans copie, éprouvé en HTTP sur une base
// jetable et un dossier temporaire.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_dossiers';
process.env.NODE_ENV = 'test';
process.env.LOCAL_MODE = '0';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-dossiers-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, serveur, BASE, disponible = false, BD;
const comptes = {};

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_dossiers');
        await admin.query('CREATE DATABASE inko_test_dossiers CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_dossiers');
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
        for (const nom of ['Maman', 'Lina', 'Sam']) {
            const r = await (await fetch(BASE + '/auth/register', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: nom, email: nom.toLowerCase() + '@exemple.test', password: mdp() }),
            })).json();
            comptes[nom] = { id: r.user.id, jeton: r.token };
        }
        BD = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-bd-'));
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_dossiers'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
    if (BD) fs.rmSync(BD, { recursive: true, force: true });
});

const { fabriquerZip } = require('./helpers/zip');
async function api(methode, chemin, jeton, corps) {
    const r = await fetch(BASE + chemin, {
        method: methode,
        headers: { 'Content-Type': 'application/json', ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}) },
        body: corps ? JSON.stringify(corps) : undefined,
    });
    const type = r.headers.get('content-type') || '';
    return { statut: r.status, type, corps: type.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

test('suivre un dossier : séries et tomes, couverture, lecture, sans copie ni quota', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const M = comptes.Maman.jeton;
    fs.mkdirSync(path.join(BD, 'Lanfeust'));
    fs.writeFileSync(path.join(BD, 'Lanfeust', 'Lanfeust T01.cbz'), fabriquerZip([['01.png', PNG, false], ['ComicInfo.xml', '<ComicInfo><Title>Ivoire du Magohamoth</Title><Series>Lanfeust de Troy</Series><Volume>1</Volume><Writer>Arleston</Writer></ComicInfo>', true]]));
    fs.writeFileSync(path.join(BD, 'Lanfeust', 'Lanfeust T02.cbz'), fabriquerZip([['a.png', 'x', false]]));
    fs.writeFileSync(path.join(BD, 'Livre.pdf'), '%PDF-1.4\n%%EOF');
    fs.writeFileSync(path.join(BD, 'Ancien.cbr'), 'Rar!');
    fs.writeFileSync(path.join(BD, 'Faux.cbz'), 'pas un zip');

    assert.strictEqual((await api('POST', '/admin/dossiers', comptes.Lina.jeton, { chemin: BD })).statut, 403, 'administrateur seulement');
    const refus = await api('POST', '/admin/dossiers', M, { chemin: 'BD' });
    assert.strictEqual(refus.statut, 400);
    assert.strictEqual(refus.corps.champ, 'chemin');

    const r = await api('POST', '/admin/dossiers', M, { chemin: BD });
    assert.strictEqual(r.statut, 201);
    assert.deepStrictEqual(r.corps.bilan, { ajoutes: 3, modifies: 0, retires: 0, total: 4, nonLus: 1, tronque: false });
    assert.strictEqual(r.corps.dossier.nonLus, 1);
    assert.strictEqual((await api('POST', '/admin/dossiers', M, { chemin: path.join(BD, 'Lanfeust') })).corps.code, 'DEJA_SUIVI');

    const l = await api('GET', '/library/local', M);
    const par = Object.fromEntries(l.corps.items.map((it) => [it.meta.fichier, it]));
    assert.deepStrictEqual(Object.keys(par).sort(), ['Lanfeust/Lanfeust T01.cbz', 'Lanfeust/Lanfeust T02.cbz', 'Livre.pdf']);
    const t1 = par['Lanfeust/Lanfeust T01.cbz'];
    assert.strictEqual(t1.title, 'Ivoire du Magohamoth');
    assert.strictEqual(t1.meta.serie, 'Lanfeust de Troy');
    assert.strictEqual(t1.meta.tome, '1');
    assert.deepStrictEqual(t1.meta.auteurs, ['Arleston']);
    assert.strictEqual(par['Lanfeust/Lanfeust T02.cbz'].title, 'Lanfeust — Tome 2');
    assert.strictEqual(l.corps.quota.utilise, 0, 'un dossier suivi ne prend pas de quota');
    assert.strictEqual(t1.cover, `/api/library/local/${t1.id}/couverture`);
    assert.strictEqual(par['Livre.pdf'].cover, null);

    const c = await api('GET', `/library/local/${t1.id}/couverture`, M);
    assert.strictEqual(c.type, 'image/png');
    assert.ok(c.corps.equals(PNG));
    const f = await api('GET', `/library/local/${par['Livre.pdf'].id}/file`, M);
    assert.strictEqual(f.corps.toString(), '%PDF-1.4\n%%EOF');
    assert.strictEqual((await api('GET', `/library/local/${t1.id}/file`, comptes.Lina.jeton)).statut, 404, 'un autre compte ne lit pas');
    assert.strictEqual((await api('DELETE', `/library/local/${t1.id}`, M)).corps.code, 'DOSSIER_SURVEILLE');
    assert.deepStrictEqual(fs.readdirSync(process.env.INKO_UPLOADS_DIR), [], 'rien n’est copié');
});

test('relire : nouveau fichier, fichier changé, fichier parti — les notes restent', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const M = comptes.Maman.jeton;
    const [{ id }] = (await api('GET', '/admin/dossiers', M)).corps.dossiers;
    const avant = (await api('GET', '/library/local', M)).corps.items;
    const t2 = avant.find((it) => it.meta.fichier.endsWith('T02.cbz'));
    await api('PUT', `/library/local/${t2.id}`, M, { meta: { ...t2.meta, notes: 'à relire' } });
    fs.writeFileSync(path.join(BD, 'Lanfeust', 'Lanfeust T03.cbz'), fabriquerZip([['a.png', 'y', false]]));
    fs.writeFileSync(path.join(BD, 'Lanfeust', 'Lanfeust T02.cbz'), fabriquerZip([['a.png', 'plus long', false]]));
    fs.rmSync(path.join(BD, 'Livre.pdf'));
    const r = await api('POST', `/admin/dossiers/${id}/analyser`, M, {});
    assert.deepStrictEqual([r.corps.bilan.ajoutes, r.corps.bilan.modifies, r.corps.bilan.retires], [1, 1, 1]);
    const apres = (await api('GET', '/library/local', M)).corps.items;
    assert.strictEqual(apres.find((it) => it.id === t2.id).meta.notes, 'à relire');
    assert.ok(!apres.some((it) => it.meta.fichier === 'Livre.pdf'));
    // Un passage sans changement ne touche à rien.
    const rien = await api('POST', `/admin/dossiers/${id}/analyser`, M, {});
    assert.deepStrictEqual([rien.corps.bilan.ajoutes, rien.corps.bilan.modifies, rien.corps.bilan.retires], [0, 0, 0]);
});

test('retirer le dossier : ses fichiers quittent la liste, le disque n’est pas touché', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const M = comptes.Maman.jeton;
    const [{ id }] = (await api('GET', '/admin/dossiers', M)).corps.dossiers;
    const r = await api('DELETE', `/admin/dossiers/${id}`, M);
    assert.strictEqual(r.corps.retires, 3);
    assert.strictEqual((await api('GET', '/library/local', M)).corps.items.length, 0);
    assert.ok(fs.existsSync(path.join(BD, 'Lanfeust', 'Lanfeust T01.cbz')));
});
