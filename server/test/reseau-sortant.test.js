// CNF-07 : proxy, réseau par source et DNS chiffré.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.NODE_ENV = 'test';
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-reseau-'));
process.env.INKO_REGLAGES_DIR = dossier;

const R = require('../lib/reseau-sortant');
R.connaitreSources(() => [{ id: 'mangadex', baseUrl: 'https://mangadex.org' }, { id: 'weebcentral', baseUrl: 'https://weebcentral.com' }]);

test.after(() => { R._reinitialiser(); delete process.env.INKO_REGLAGES_DIR; fs.rmSync(dossier, { recursive: true, force: true }); });
test.beforeEach(() => { R._reinitialiser(); fs.rmSync(path.join(dossier, 'reseau.json'), { force: true }); });

test('par défaut, rien ne change : le réglage du système s’applique', () => {
    assert.deepStrictEqual(R.publics().general, 'systeme');
    const d = R.pourHote('api.mangadex.org');
    assert.strictEqual(d.proxy, null);
    assert.strictEqual(d.direct, false);
    assert.deepStrictEqual(R.argumentsCurl('https://api.mangadex.org/x'), []);
    const c = R.configAxios({ url: 'https://api.mangadex.org/x' });
    assert.strictEqual(c.proxy, undefined, 'HTTPS_PROXY de la machine reste suivi');
    assert.strictEqual(c.lookup, undefined);
});

test('un proxy, une source en direct, le reste par le proxy', () => {
    R.enregistrer({ proxy: 'http://moi:secret@10.0.0.2:3128', general: 'proxy', sources: { weebcentral: 'direct', mangadex: 'defaut', '../x': 'proxy' } });
    const c = R.configAxios({ url: 'https://uploads.mangadex.org/a.png' });
    assert.deepStrictEqual(c.proxy, { protocol: 'http', host: '10.0.0.2', port: 3128, auth: { username: 'moi', password: 'secret' } });
    assert.deepStrictEqual(R.argumentsCurl('https://weebcentral.com/series/1'), ['--noproxy', '*'], 'une source réglée en direct');
    assert.deepStrictEqual(R.argumentsCurl('https://exemple.org/'), ['-x', 'http://moi:secret@10.0.0.2:3128']);
    assert.deepStrictEqual(R.configAxios({ url: 'http://127.0.0.1:8088/api' }).proxy, undefined, 'le local ne sort pas');
    assert.deepStrictEqual(R.configAxios({ url: 'https://weebcentral.com', proxy: { host: 'autre' } }).proxy, { host: 'autre' }, 'un choix explicite du code reste le sien');

    const p = R.publics();
    assert.ok(!JSON.stringify(p).includes('secret'), 'le mot de passe ne ressort jamais');
    assert.match(p.proxy, /moi:/);
    assert.deepStrictEqual(p.sources, { weebcentral: 'direct' }, 'identifiants invalides et « défaut » ne sont pas gardés');
    assert.strictEqual(fs.statSync(path.join(dossier, 'reseau.json')).mode & 0o077, 0, 'fichier lisible par le seul propriétaire');
});

test('le DNS chiffré se pose sur axios et sur curl, avec une adresse de résolveur écrite en dur', () => {
    R.enregistrer({ doh: 'quad9' });
    const c = R.configAxios({ url: 'https://mangadex.org' });
    assert.strictEqual(typeof c.lookup, 'function');
    assert.deepStrictEqual(R.argumentsCurl('https://mangadex.org'), ['--doh-url', 'https://9.9.9.9:5053/dns-query']);
    for (const d of Object.values(R.DOH)) assert.match(new URL(d.url).hostname, /^\d+\.\d+\.\d+\.\d+$/);
});

test('une adresse IP ne passe pas par le DNS chiffré', (t, fin) => {
    R.lookupDoh(R.DOH.cloudflare)('127.0.0.1', {}, (err, adresse) => { assert.ifError(err); assert.strictEqual(adresse, '127.0.0.1'); fin(); });
});

test('les réglages incohérents sont refusés', () => {
    for (const mauvais of [{ proxy: 'socks5://1.2.3.4:1080' }, { proxy: 'http://sans-port' }, { proxy: 'http://h:1/chemin' }, { general: 'proxy' }, { sources: { mangadex: 'proxy' } }]) {
        assert.throws(() => R.enregistrer(mauvais), (e) => e.status === 400, JSON.stringify(mauvais));
    }
});

test('renvoyer le mot de passe masqué garde l’ancien', () => {
    R.enregistrer({ proxy: 'http://moi:secret@10.0.0.2:3128' });
    const masque = R.publics().proxy;
    let rendu = null;
    R.servirEcriture({ body: { proxy: masque, general: 'proxy' } }, { json: (x) => { rendu = x; }, status: () => ({ json: () => {} }) }, (e) => { throw e; });
    assert.ok(rendu);
    assert.deepStrictEqual(R.argumentsCurl('https://exemple.org/'), ['-x', 'http://moi:secret@10.0.0.2:3128']);
});
