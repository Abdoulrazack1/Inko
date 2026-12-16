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

// SRC-05 : un site qui a déménagé, sans attendre la mise à jour de l'extension.
test('une source qui a déménagé est appelée à sa nouvelle adresse', () => {
    R.enregistrer({ adresses: { weebcentral: 'https://weebcentral.net/', mangadex: '' } });
    assert.deepStrictEqual(R.publics().adresses, { weebcentral: 'https://weebcentral.net' }, 'réduite à son origine ; vide = pas de déménagement');
    assert.strictEqual(R.adresseDe('weebcentral'), 'https://weebcentral.net');
    assert.strictEqual(R.adresseDe('mangadex'), null);

    // axios : adresse relative à baseURL, adresse complète, variante www.
    const c = R.configAxios({ baseURL: 'https://weebcentral.com', url: '/series/1?x=2' });
    assert.strictEqual(c.url, 'https://weebcentral.net/series/1?x=2');
    assert.strictEqual(c.baseURL, undefined);
    assert.strictEqual(R.configAxios({ url: 'https://www.weebcentral.com/a' }).url, 'https://weebcentral.net/a');
    // Ni les CDN d'images, ni les autres sources ne bougent.
    assert.strictEqual(R.configAxios({ url: 'https://planeptune.us/p.png' }).url, 'https://planeptune.us/p.png');
    assert.strictEqual(R.reecrire('https://api.mangadex.org/manga'), 'https://api.mangadex.org/manga');
    assert.strictEqual(R.reecrire('https://cdn.weebcentral.com/x.png'), 'https://cdn.weebcentral.com/x.png', 'un sous-domaine n’est pas le site');
    assert.deepStrictEqual(R.hotesDemenages(), ['weebcentral.net']);
});

test('le nouveau domaine garde le chemin réseau choisi pour sa source', () => {
    R.enregistrer({ proxy: 'http://10.0.0.2:3128', general: 'systeme', sources: { weebcentral: 'proxy' }, adresses: { weebcentral: 'https://weebcentral.net' } });
    assert.deepStrictEqual(R.argumentsCurl('https://weebcentral.net/x'), ['-x', 'http://10.0.0.2:3128']);
    assert.strictEqual(R.configAxios({ url: 'https://weebcentral.com/x' }).proxy.host, '10.0.0.2');
});

test('une nouvelle adresse invalide est refusée', () => {
    for (const a of ['ftp://weebcentral.net', 'https://weebcentral.net/chemin', 'https://moi:mdp@weebcentral.net', 'pas une adresse']) {
        assert.throws(() => R.enregistrer({ adresses: { weebcentral: a } }), /Nouvelle adresse invalide/, a);
    }
});

test('chaque page n’enregistre que ce qu’elle montre', () => {
    const appel = (body) => {
        let sortie = null, code = 200;
        R.servirEcriture({ body }, { json: (x) => { sortie = x; }, status: (c) => { code = c; return { json: (x) => { sortie = x; } }; } }, (e) => { throw e; });
        return { code, sortie };
    };
    appel({ adresses: { weebcentral: 'https://weebcentral.net' } });
    appel({ adresses: { mangadex: 'https://mangadex.example' } });
    // La carte « Réseau du hub » renvoie ses champs, sans les adresses.
    const r = appel({ proxy: '', general: 'direct', doh: 'non', sources: {} });
    assert.strictEqual(r.code, 200);
    assert.deepStrictEqual(r.sortie.adresses, { weebcentral: 'https://weebcentral.net', mangadex: 'https://mangadex.example' });
    assert.strictEqual(r.sortie.general, 'direct');
    // Une adresse vide n'efface que la sienne.
    assert.deepStrictEqual(appel({ adresses: { mangadex: '' } }).sortie.adresses, { weebcentral: 'https://weebcentral.net' });
    assert.strictEqual(R.publics().general, 'direct', 'la page Sources ne touche pas au reste');
});
