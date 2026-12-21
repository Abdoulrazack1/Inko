// HUB-07 — « Où sont mes données ».
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-emplacements-'));
process.env.BACKUP_DIR = path.join(racine, 'sauvegardes');
process.env.INKO_UPLOADS_DIR = path.join(racine, 'absent');
fs.mkdirSync(process.env.BACKUP_DIR);
const emplacements = require('../lib/emplacements');
const ctrl = require('../controllers/emplacements.controller');
test.after(() => fs.rmSync(racine, { recursive: true, force: true }));

const de = (cle) => emplacements.lister().find((e) => e.cle === cle);
async function appeler(fn, req) {
    const r = { code: 200, corps: null };
    const res = { status(c) { r.code = c; return res; }, json(x) { r.corps = x; return res; } };
    await fn({ headers: {}, params: {}, ip: '127.0.0.1', socket: { remoteAddress: '127.0.0.1' }, ...req }, res, (e) => { throw e; });
    return r;
}

test('les vrais dossiers, et s’ils existent', () => {
    assert.equal(de('sauvegardes').chemin, path.resolve(process.env.BACKUP_DIR));
    assert.equal(de('sauvegardes').existe, true);
    assert.equal(de('imports').existe, false);
});

test('base embarquée : son dossier ; MySQL : son adresse, jamais le mot de passe', () => {
    const avant = { ...process.env };
    process.env.DB_PORT = '3406';
    assert.match(de('base').chemin, /Inko[\\/]db$/);
    process.env.DB_PORT = '3306'; process.env.DB_USER = 'compte-x'; process.env.DB_PASSWORD = 'secret-x';
    assert.equal(de('base').chemin, undefined);
    assert.ok(!/secret-x|compte-x/.test(JSON.stringify(emplacements.lister())));
    for (const k of ['DB_PORT', 'DB_USER', 'DB_PASSWORD']) { if (avant[k] === undefined) delete process.env[k]; else process.env[k] = avant[k]; }
});

test('ouvrir : un nom connu seulement, sans passer par un shell', () => {
    const lances = [];
    const lancer = (...a) => { lances.push(a); return {}; };
    for (const faux of ['..', 'C:\\Windows', 'base; calc', '', 'imports']) assert.equal(emplacements.ouvrir(faux, lancer), false, faux);
    assert.equal(lances.length, 0);
    assert.equal(emplacements.ouvrir('sauvegardes', lancer), true);
    const [programme, args, options] = lances[0];
    assert.match(programme, /explorer\.exe$/);
    assert.deepEqual(args, [path.resolve(process.env.BACKUP_DIR)]);
    assert.ok(!options.shell);
});

test('ouvrir est refusé à distance, par un relais, depuis un autre site, et hors de l’app installée', async () => {
    const avant = process.env.APP_VERSION, plateforme = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
        process.env.APP_VERSION = '9.9.9';
        const params = { cle: 'inconnu' };   // 404 = la garde est passée, sans rien lancer
        assert.equal((await appeler(ctrl.ouvrir, { params })).code, 404);
        assert.equal((await appeler(ctrl.ouvrir, { params, ip: '192.168.1.9', socket: { remoteAddress: '192.168.1.9' } })).code, 403);
        assert.equal((await appeler(ctrl.ouvrir, { params, headers: { 'x-forwarded-for': '10.0.0.2' } })).code, 403);
        assert.equal((await appeler(ctrl.ouvrir, { params, headers: { origin: 'https://ailleurs.example' } })).code, 403);
        assert.equal((await appeler(ctrl.lire, { ip: '192.168.1.9', socket: { remoteAddress: '192.168.1.9' } })).corps.ouvrable, false);
        delete process.env.APP_VERSION;
        assert.equal((await appeler(ctrl.ouvrir, { params })).code, 403);
    } finally {
        Object.defineProperty(process, 'platform', plateforme);
        if (avant === undefined) delete process.env.APP_VERSION; else process.env.APP_VERSION = avant;
    }
});
