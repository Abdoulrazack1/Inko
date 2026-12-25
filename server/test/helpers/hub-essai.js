// Un hub d'essai sur sa propre base jetable. Lancé par `fork`, il est le
// DEUXIÈME hub d'un test : la connexion à la base est unique par processus.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

/** À appeler avant tout autre `require` du serveur. */
function preparer(nom) {
    process.env.DB_NAME = nom;
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
    process.env.INKO_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), nom + '-'));
    process.env.BACKUP_DIR = path.join(process.env.INKO_UPLOADS_DIR, 'sauvegardes');
}
async function ouvrir(nom) {
    const admin = await require('mysql2/promise').createConnection({
        host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
        user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500,
    });
    await admin.query(`DROP DATABASE IF EXISTS ${nom}; CREATE DATABASE ${nom} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE ${nom}`);
    await admin.query(fs.readFileSync(path.join(__dirname, '..', '..', 'db', 'schema.sql'), 'utf8'));
    const { pool } = require('../../config/db');
    await require('../../db/migrate').ensureSchema();
    const app = require('express')();
    app.use(require('express').json({ limit: '2mb' }));
    app.use('/api', require('../../routes'));
    app.use(require('../../middleware/errorHandler').errorHandler);
    const serveur = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    const fermer = async () => {
        serveur.closeAllConnections(); serveur.close();
        await pool.end().catch(() => {});
        await admin.query(`DROP DATABASE IF EXISTS ${nom}`); await admin.end();
        fs.rmSync(process.env.INKO_UPLOADS_DIR, { recursive: true, force: true });
    };
    return { pool, base: `http://127.0.0.1:${serveur.address().port}`, fermer };
}
module.exports = { preparer, ouvrir };

// `node --test` ouvre aussi ce fichier, sans nom de base : il n'a alors rien à faire.
if (require.main === module && process.argv[2]) {
    const nom = process.argv[2];
    preparer(nom);
    ouvrir(nom).then((h) => {
        process.on('message', async (m) => { if (m === 'fin') { await h.fermer(); process.exit(0); } });
        process.send({ base: h.base });
    }, (e) => { process.send({ erreur: e.message }); process.exit(1); });
}
