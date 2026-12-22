// Le profil public et les statistiques annoncent la même série de jours.
process.env.DB_NAME = 'inko_test_serie';
process.env.NODE_ENV = 'test';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let pool, uid, disponible = false;

before(async () => {
    try {
        const admin = await require('mysql2/promise').createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_serie; CREATE DATABASE inko_test_serie CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE inko_test_serie');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        await admin.end();
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const [r] = await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('nuit', 'n@exemple.test', 'x')");
        uid = r.insertId;
        disponible = true;
    } catch (e) { if (process.env.REQUIRE_DB_TESTS) throw e; }
});
after(async () => {
    if (!disponible) return;
    await pool.query('DROP DATABASE IF EXISTS inko_test_serie');
    await pool.end();
});

const appeler = (f, req) => new Promise((ok, ko) => f(
    { user: { id: uid }, query: {}, params: {}, headers: {}, ...req },
    { status() { return this; }, set() { return this; }, json: ok }, ko));

/** L'instant où commence le jour en cours à Paris. */
function minuitDuLecteur() {
    const { jour } = require('../lib/jours');
    const auj = jour(new Date());
    const d = new Date(auj + 'T12:00:00Z');
    while (jour(d) === auj) d.setUTCMinutes(d.getUTCMinutes() - 30);
    return d.getTime() + 30 * 60e3;
}
const H = 3600e3;
for (const [nom, heures, attendu] of [
    ['lu hier et avant-hier, pas encore aujourd’hui', [-12, -36], 2],
    ['lu hier juste après minuit et avant-hier soir', [-23.9, -26], 2],
    ['dernière lecture avant-hier : la série est finie', [-25, -49], 0],
]) {
    test(nom + ' : même série sur le profil et dans les statistiques', async (t) => {
        if (!disponible) return t.skip('pas de base');
        await pool.query('DELETE FROM read_chapters');
        for (const h of heures) {
            await pool.query('INSERT INTO read_chapters (user_id, manga_id, chapter_id, read_at) VALUES (?, ?, ?, ?)',
                [uid, 'm', 'c' + h, new Date(minuitDuLecteur() + h * H)]);
        }
        const stats = await appeler(require('../controllers/compte/activite').getStats, {});
        const profil = await appeler(require('../controllers/profile.controller').publicProfile, { params: { username: 'nuit' } });
        assert.equal(stats.streak.current, attendu, 'statistiques');
        assert.equal(profil.stats.streak, attendu, 'profil');
    });
}
