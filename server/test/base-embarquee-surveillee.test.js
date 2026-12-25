// La base embarquée est relancée si elle tombe, et tout s'arrête avec la fenêtre (PLT-17).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const jusqua = async (f, ms = 8000) => { for (const fin = Date.now() + ms; Date.now() < fin; await pause(50)) if (await f()) return true; return false; };

// Une fausse base : un programme qui écoute sur le port demandé.
test('la base embarquée tombée est relancée', { skip: process.platform === 'win32' && 'la fausse base est un script' }, async () => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-base-'));
    const port = await new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
    fs.mkdirSync(path.join(dossier, 'bin'));
    fs.writeFileSync(path.join(dossier, 'bin', 'mariadbd.exe'), `#!${process.execPath}
const port = process.argv.find((a) => a.startsWith('--port=')).slice(7);
require('fs').appendFileSync(${JSON.stringify(path.join(dossier, 'pids'))}, process.pid + '\\n');
require('net').createServer((s) => s.end()).listen(port, '127.0.0.1');
`, { mode: 0o755 });
    process.env.INKO_EMBEDDED_DB_PORT = String(port);
    process.env.INKO_MARIADB_DIR = dossier;
    process.env.APPDATA = dossier;
    const { surveiller, lancerMariadb, tuerMariadb } = require('../lib/embedded-db').__test;
    const dire = console.log; console.log = () => {};
    const pids = () => { try { return fs.readFileSync(path.join(dossier, 'pids'), 'utf8').trim().split('\n'); } catch (e) { return []; } };
    const repond = () => new Promise((ok) => { const s = net.connect(port, '127.0.0.1'); s.once('connect', () => { s.destroy(); ok(true); }); s.once('error', () => ok(false)); });
    let minuteur;
    try {
        lancerMariadb();
        assert.ok(await jusqua(repond), 'la fausse base démarre');
        minuteur = surveiller(60);
        await pause(300);
        assert.strictEqual(pids().length, 1, 'une base qui répond n’est pas relancée');
        process.kill(Number(pids()[0]), 'SIGKILL');
        assert.ok(await jusqua(() => pids().length === 2) && await jusqua(repond), 'elle est relancée');
        await pause(300);
        assert.strictEqual(pids().length, 2, 'une seule fois');
    } finally {
        clearInterval(minuteur); tuerMariadb(); console.log = dire;
        await pause(100);
        fs.rmSync(dossier, { recursive: true, force: true });
    }
});

test('le serveur de l’app s’arrête quand la fenêtre disparaît', async () => {
    // Une base injoignable et aucune base embarquée : le serveur resterait à attendre.
    const muet = net.createServer(() => {}).listen(0, '127.0.0.1');
    await new Promise((ok) => muet.once('listening', ok));
    const { port } = /** @type {import('net').AddressInfo} */ (muet.address());
    const enfant = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
        env: { ...process.env, INKO_LANCEMENT: 'x', DB_HOST: '127.0.0.1', DB_PORT: String(port), INKO_EMBEDDED_DB_PORT: '1', INKO_MARIADB_DIR: '/absent' },
        stdio: ['pipe', 'ignore', 'ignore'],
    });
    const sortie = new Promise((ok) => enfant.once('exit', ok));
    await pause(700);
    assert.strictEqual(enfant.exitCode, null, 'il tourne tant que la fenêtre est là');
    enfant.stdin.end();
    assert.strictEqual(await Promise.race([sortie, pause(7000).then(() => 'toujours là')]), 0);
    muet.close();
});
