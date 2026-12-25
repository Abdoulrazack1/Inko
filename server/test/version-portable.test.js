// PLT-09 : sur une clé USB, le serveur ne prend ni la base ni l'installeur de
// l'ordinateur prêté. L'ouverture en vrai est dans scripts/release/essayer-portable.ps1.
'use strict';
const { test, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { fork } = require('child_process');
const M = require('../controllers/update.controller');
const env = { ...process.env };
afterEach(() => { for (const c of ['INKO_PORTABLE', 'APP_VERSION']) if (env[c] === undefined) delete process.env[c]; else process.env[c] = env[c]; });
const appeler = async (route, req = {}) => { const r = { statut: 200 }; await route(req, { status(n) { r.statut = n; return this; }, json(x) { r.corps = x; } }, (e) => { throw e; }); return r; };

test('aucun installeur ne se lance, et la version d’avant n’est pas proposée', async () => {
    process.env.INKO_PORTABLE = '1'; process.env.APP_VERSION = '2.9.0';
    const r = await appeler(M.runUpdate, { body: {} });
    assert.deepEqual([r.statut, r.corps.code], [409, 'PORTABLE']);
    assert.deepEqual((await appeler(M.precedente)).corps, { version: null });
});

test('un MySQL présent sur l’ordinateur n’est même pas appelé', async () => {
    let visites = 0;
    const mysql = net.createServer((s) => { visites++; s.destroy(); });
    await new Promise((f) => mysql.listen(0, '127.0.0.1', f));
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-portable-')), essai = path.join(dossier, 'essai.js');
    fs.writeFileSync(essai, `require(${JSON.stringify(path.join(__dirname, '..', 'lib', 'embedded-db.js'))}).ensureDatabase().catch((e) => { process.send(e.message); process.exit(0); });`);
    const lancer = (plus) => new Promise((f) => {
        const p = fork(essai, [], { silent: true, env: { ...env, APPDATA: dossier, HOME: dossier, DB_HOST: '127.0.0.1', DB_PORT: String(mysql.address().port), INKO_EMBEDDED_DB_PORT: '1', INKO_MARIADB_DIR: dossier, ...plus } });
        p.once('message', f);
    });
    try {
        assert.match(await lancer({ INKO_PORTABLE: '1' }), /MariaDB embarquée absente/);
        assert.equal(visites, 0);
        assert.match(await lancer({ INKO_PORTABLE: '' }), /MariaDB embarquée absente/);
        assert.ok(visites > 0, 'l’application installée, elle, le cherche');
    } finally { mysql.close(); fs.rmSync(dossier, { recursive: true, force: true }); }
});
