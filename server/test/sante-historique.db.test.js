// SRC-06 : l'historique de santé part en base, s'additionne, et se relit — sur une base jetable.
'use strict';
const fs = require('fs');
const path = require('path');
process.env.DB_NAME = 'inko_test_sante';
process.env.NODE_ENV = 'test';
const { test, before, after } = require('node:test');
const assert = require('node:assert');

let pool, admin, disponible = false;
before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
            multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_sante');
        await admin.query('CREATE DATABASE inko_test_sante CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_sante');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});
after(async () => {
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_sante'); await admin.end(); } } catch (e) { /* rien */ }
});

test('deux envois de la même heure s’additionnent, et la lecture les résume', async (t) => {
    if (!disponible) return t.skip('MySQL indisponible');
    const H = require('../lib/sante-historique');
    H._enAttente.clear();
    const maintenant = Date.now();
    H.noter('essai', 'ok', null, maintenant);
    H.noter('essai', 'echec', 'Site source indisponible (HTTP 403)', maintenant);
    assert.strictEqual(await H.vider(), 1);
    H.noter('essai', 'ok', null, maintenant);
    await H.vider();
    const [[ligne]] = await pool.query('SELECT oks, fails, erreur FROM source_sante_heures WHERE source = ?', ['essai']);
    assert.deepStrictEqual({ ...ligne }, { oks: 2, fails: 1, erreur: 'Site source indisponible (HTTP 403)' });
    // Une heure hors rétention part au prochain envoi.
    await pool.query('INSERT INTO source_sante_heures (source, heure, oks) VALUES (?, ?, 1)', ['vieux', H.heureDe(maintenant) - 31 * 24]);
    H.noter('essai', 'ok', null, maintenant);
    await H.vider();
    const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM source_sante_heures WHERE source = ?', ['vieux']);
    assert.strictEqual(Number(n.n), 0);

    const r = (await H.lire(7, maintenant)).essai;
    assert.strictEqual(r.jours[6].dispo, 75);
    assert.match(r.dernierePanne.cause, /refuse l’accès/);
});
