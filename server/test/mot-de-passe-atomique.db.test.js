// DAT-09 — changer ou réinitialiser un mot de passe : tout passe, ou rien.
// Une panne provoquée à la dernière étape ne doit laisser aucune trace.
process.env.DB_NAME = 'inko_test_mdp';
process.env.NODE_ENV = 'test';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

let pool, auth, uid, disponible = false;
const MAIL = 'p@exemple.test', ANCIEN = 'Ancienne-phrase-42', NOUVEAU = 'Nouvelle-phrase-77';

before(async () => {
    try {
        const admin = await require('mysql2/promise').createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_mdp; CREATE DATABASE inko_test_mdp CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE inko_test_mdp');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        await admin.end();
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        auth = require('../controllers/auth.controller');
        const [r] = await pool.query('INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)', ['P', MAIL, await bcrypt.hash(ANCIEN, 4)]);
        uid = r.insertId;
        disponible = true;
    } catch (e) { if (process.env.REQUIRE_DB_TESTS) throw e; }
});
after(async () => {
    if (!disponible) return;
    await pool.query('DROP DATABASE IF EXISTS inko_test_mdp');
    await pool.end();
});

const appeler = (f, body) => new Promise((resolve) => {
    const res = { code: 200, status(c) { this.code = c; return this; }, cookie() { return this; }, json(j) { resolve({ code: this.code, j }); } };
    const req = { body, user: { id: uid, username: 'P', email: MAIL }, headers: {}, get() { return ''; }, ip: '127.0.0.1', secure: false };
    f(req, res, (e) => resolve({ erreur: e }));
});
const etat = async () => {
    const [[u]] = await pool.query('SELECT password_hash, token_version FROM users WHERE id = ?', [uid]);
    const [[l]] = await pool.query("SELECT used FROM password_resets WHERE token = 'jeton'");
    const [[s]] = await pool.query("SELECT COUNT(*) AS n FROM sessions WHERE id = 'intrus'");
    return { ancien: await bcrypt.compare(ANCIEN, u.password_hash), version: u.token_version, lien: l && l.used, intrus: s.n };
};
const preparer = async () => {
    await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(ANCIEN, 4), uid]);
    await pool.query('DELETE FROM password_resets'); await pool.query('DELETE FROM sessions');
    await pool.query("INSERT INTO password_resets (email, token, expires_at) VALUES (?, 'jeton', NOW() + INTERVAL 1 HOUR)", [MAIL]);
    await pool.query("INSERT INTO sessions (id, user_id, expires_at) VALUES ('intrus', ?, NOW() + INTERVAL 1 DAY)", [uid]);
};
// La base refuse la révocation : c'est la dernière étape importante.
const enPanne = async (f) => {
    await pool.query("CREATE TRIGGER panne BEFORE DELETE ON sessions FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'panne'");
    try { return await f(); } finally { await pool.query('DROP TRIGGER panne'); }
};

for (const [nom, agir] of [
    ['réinitialiser', () => appeler(auth.resetPassword, { email: MAIL, token: 'jeton', newPassword: NOUVEAU })],
    ['changer', () => appeler(auth.changePassword, { currentPassword: ANCIEN, newPassword: NOUVEAU })],
]) {
    test(`${nom} : une panne en route ne laisse rien à moitié fait`, async (t) => {
        if (!disponible) return t.skip('MySQL injoignable');
        await preparer();
        const avant = await etat();
        const r = await enPanne(agir);
        assert.ok(r.erreur, 'la panne est signalée, pas avalée');
        assert.deepStrictEqual(await etat(), avant);
    });
    test(`${nom} : sans panne, mot de passe changé et intrus déconnecté`, async (t) => {
        if (!disponible) return t.skip('MySQL injoignable');
        await preparer();
        const avant = await etat();
        const r = await agir();
        assert.strictEqual(r.code, 200, JSON.stringify(r.j || String(r.erreur)));
        const apres = await etat();
        assert.strictEqual(apres.ancien, false);
        assert.strictEqual(apres.intrus, 0);
        assert.strictEqual(apres.version, avant.version + 1);
    });
}

test('le même lien envoyé six fois à la fois ne sert qu’une fois', async (t) => {
    if (!disponible) return t.skip('MySQL injoignable');
    await preparer();
    const rs = await Promise.all(Array.from({ length: 6 }, () => appeler(auth.resetPassword, { email: MAIL, token: 'jeton', newPassword: NOUVEAU })));
    assert.deepStrictEqual(rs.map((r) => r.code).sort(), [200, 400, 400, 400, 400, 400], JSON.stringify(rs.map((r) => String(r.erreur))));
});
