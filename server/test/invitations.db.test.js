// ============================================================
// CPT-05 : inscriptions ouvertes, sur invitation ou fermées, et liens
// d'invitation à usage unique, éprouvés en HTTP sur une base jetable.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DB_NAME = 'inko_test_invitations';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-invitations-'));

const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, serveur, BASE, disponible = false, A, B, idA, idB;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_invitations');
        await admin.query('CREATE DATABASE inko_test_invitations CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_invitations');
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
        const a = await inscrire('Admin'); A = a.token; idA = a.user.id;
        const b = await inscrire('Voisine'); B = b.token; idB = b.user.id;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});

after(async () => {
    try { if (serveur) await new Promise(ok => serveur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_invitations'); await admin.end(); } } catch (e) { /* rien */ }
    fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
});

const app = async (m, chemin, j, corps) => {
    const r = await fetch(BASE + chemin, { method: m, headers: { ...(j ? { Authorization: 'Bearer ' + j } : {}), ...(corps ? { 'Content-Type': 'application/json' } : {}) }, body: corps ? JSON.stringify(corps) : undefined });
    let json = null; try { json = await r.clone().json(); } catch (e) { /* pas du JSON */ }
    return { statut: r.status, json };
};

const mdp = () => 'Phrase-' + require('crypto').randomBytes(12).toString('hex');
const creer = (u, invitation) => app('POST', '/auth/register', null, { username: u, email: u.toLowerCase() + '@exemple.test', password: mdp(), invitation });

test('le premier compte est administrateur, et peut régler le mode', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    assert.strictEqual((await app('GET', '/admin/inscriptions', A)).json.mode, 'ouvertes');
    assert.strictEqual((await app('GET', '/admin/inscriptions', B)).statut, 403);
    assert.strictEqual((await app('PUT', '/admin/inscriptions', B, { mode: 'fermees' })).statut, 403);
    assert.strictEqual((await app('PUT', '/admin/inscriptions', A, { mode: 'nimporte' })).statut, 400);
    assert.strictEqual((await app('PUT', '/admin/inscriptions', A, { mode: 'fermees' })).statut, 200);
    assert.strictEqual((await app('GET', '/auth/inscriptions')).json.mode, 'fermees');
    const r = await creer('Refusee');
    assert.strictEqual(r.statut, 403);
    assert.strictEqual(r.json.code, 'INSCRIPTIONS_FERMEES');
});

test('sur invitation : sans lien refusé, avec lien accepté une seule fois', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    await app('PUT', '/admin/inscriptions', A, { mode: 'invitation' });
    assert.strictEqual((await creer('SansLien')).json.code, 'INVITATION_REQUISE');
    assert.strictEqual((await creer('FauxLien', 'pas-un-vrai-code-du-tout')).statut, 403);
    const inv = await app('POST', '/admin/invitations', A, { note: 'Pour Sam', jours: 3 });
    assert.strictEqual(inv.statut, 200);
    assert.ok(inv.json.code.length >= 20);
    assert.strictEqual(inv.json.jours, 3);
    assert.strictEqual((await app('GET', '/auth/inscriptions?invitation=' + inv.json.code)).json.invitationValide, true);
    // Le code n'est jamais gardé en clair.
    const [[ligne]] = await pool.query('SELECT empreinte FROM invitations WHERE id = ?', [inv.json.id]);
    assert.notStrictEqual(ligne.empreinte, inv.json.code);
    const sam = await creer('Sam', inv.json.code);
    assert.strictEqual(sam.statut, 200);
    assert.strictEqual((await creer('Second', inv.json.code)).statut, 403);
    assert.strictEqual((await app('GET', '/auth/inscriptions?invitation=' + inv.json.code)).json.invitationValide, false);
    const l = (await app('GET', '/admin/inscriptions', A)).json.invitations;
    const vue = l.find((x) => x.id === inv.json.id);
    assert.deepStrictEqual([vue.etat, vue.utiliseePar, vue.note], ['utilisee', 'Sam', 'Pour Sam']);
    assert.ok(!('code' in vue) && !('empreinte' in vue));
});

test('deux inscriptions en même temps avec le même lien : une seule passe', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const inv = (await app('POST', '/admin/invitations', A, {})).json;
    const r = await Promise.all(['Course1', 'Course2', 'Course3'].map((u) => creer(u, inv.code)));
    assert.strictEqual(r.filter((x) => x.statut === 200).length, 1);
});

test('une invitation expirée ou retirée ne sert plus ; l’historique s’efface', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const vieille = (await app('POST', '/admin/invitations', A, {})).json;
    await pool.query('UPDATE invitations SET expire_le = NOW() - INTERVAL 1 MINUTE WHERE id = ?', [vieille.id]);
    assert.strictEqual((await creer('Tardive', vieille.code)).statut, 403);
    const l = (await app('GET', '/admin/inscriptions', A)).json.invitations;
    assert.strictEqual(l.find((x) => x.id === vieille.id).etat, 'expiree');
    const autre = (await app('POST', '/admin/invitations', A, {})).json;
    assert.strictEqual((await app('DELETE', '/admin/invitations/' + autre.id, A)).statut, 200);
    assert.strictEqual((await creer('Retiree', autre.code)).statut, 403);
    const utilisee = l.find((x) => x.etat === 'utilisee');
    assert.strictEqual((await app('DELETE', '/admin/invitations/' + utilisee.id, A)).statut, 200);
    assert.strictEqual((await app('DELETE', '/admin/invitations/' + utilisee.id, A)).statut, 404);
    assert.strictEqual((await app('POST', '/admin/invitations', A, { jours: 90 })).statut, 400);
    await app('PUT', '/admin/inscriptions', A, { mode: 'ouvertes' });
    assert.strictEqual((await creer('Libre')).statut, 200);
});

test('les invitations ne voyagent pas dans l’export d’un compte', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const e = await app('GET', '/me/export', A);
    assert.ok(!('invitations' in (e.json.tables || e.json.donnees?.tables || {})));
});
