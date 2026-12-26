// SRC-01 : une extension tierce tourne à part — sites déclarés seulement, pas
// d'accès au disque ni aux processus, mémoire et durée bornées.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.EXT_DUREE_MS = '1500';
process.env.EXT_MEMOIRE_MO = '64';
const I = require('../lib/isolement');

const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-isolement-'));
const fichier = path.join(dossier, 'index.js');
fs.writeFileSync(fichier, `
const axios = require('axios');
module.exports = {
    id: 'isolee', name: 'Isolée', version: '1.0.0', lang: 'fr', baseUrl: 'https://essai.invalid',
    settings: [{ key: 'qualite', type: 'toggle', label: 'Qualité' }],
    configure(c) { this.reglages = c; },
    async search(o) { return { results: [{ id: '1', title: o.q + ' / ' + JSON.stringify(this.reglages || null) }] }; },
    async popular() { return { results: [] }; }, async latest() { return { results: [] }; },
    async getManga(id) { return { id, title: 'T' }; }, async getChapters() { return []; }, async getPages() { return { pages: [] }; },
    async disque() { return require('fs').readFileSync(${JSON.stringify(__filename)}, 'utf8').length; },
    async ecrire() { require('fs').writeFileSync(${JSON.stringify(path.join(dossier, 'x'))}, '1'); },
    async processus() { return require('child_process').execSync('echo oui').toString(); },
    async joindre(h) { try { await axios.get('http://' + h + '/', { timeout: 3000, proxy: false }); return 'ok'; } catch (e) { return e.code || e.message; } },
    async boucle() { for (;;) {} },
    async memoire() { const a = []; for (;;) a.push(new Array(1e6).fill(1)); },
};`);
let s;
test.before(() => { s = I.charger(fichier, { hotes: ['permis.invalid', 'mauvais hôte'] }); });
test.after(() => { s && s._arreter(); fs.rmSync(dossier, { recursive: true, force: true }); });

test('la source garde sa forme : métadonnées, méthodes, réglages transmis', async () => {
    assert.equal(s.id, 'isolee');
    assert.equal(s.isolee, true);
    assert.deepEqual(s.hotesDeclares, ['permis.invalid']);
    assert.equal(typeof s.search, 'function');
    assert.deepEqual(require('../lib/source-interface').validateSource(s).ok, true);
    s.configure({ qualite: true });
    const r = await s.search({ q: 'x' });
    assert.equal(r.results[0].title, 'x / {"qualite":true}');
});

test('ni disque hors de son dossier, ni écriture, ni processus', async () => {
    await assert.rejects(s.disque(), /restricted|ERR_ACCESS_DENIED|allow-fs-read/i);
    await assert.rejects(s.ecrire(), /restricted|ERR_ACCESS_DENIED|allow-fs-write/i);
    await assert.rejects(s.processus(), /restricted|ERR_ACCESS_DENIED|allow-child-process/i);
});

test('le réseau : un site déclaré passe le garde, tout autre est refusé', async () => {
    assert.equal(await s.joindre('127.0.0.1:9'), 'HOTE_NON_DECLARE');
    assert.equal(await s.joindre('autre.invalid'), 'HOTE_NON_DECLARE');
    assert.notEqual(await s.joindre('permis.invalid'), 'HOTE_NON_DECLARE', 'refusé par le DNS, pas par le garde');
});

test('un appel trop long arrête le processus ; il repart au suivant, réglages compris', async () => {
    await assert.rejects(s.boucle(), (e) => e.status === 504 && /plus de 2 s/.test(e.message));
    const r = await s.search({ q: 'après' });
    assert.equal(r.results[0].title, 'après / {"qualite":true}');
});

test('trop de mémoire : le processus s’arrête seul, le serveur non', async () => {
    await assert.rejects(s.memoire(), (e) => e.status === 502 || e.status === 504);
    assert.equal((await s.search({ q: 'encore' })).results.length, 1);
});

test('les hôtes déclarés sont nettoyés', () => {
    assert.deepEqual(I.hotesValides(['API.Exemple.org', '*.cdn.exemple.org', 'http://x.org', '1.2.3.4', 'localhost', 'api.exemple.org']), ['api.exemple.org', '*.cdn.exemple.org']);
});

test('au repos, le processus s’arrête ; il repart au premier appel', async () => {
    const r = I.charger(fichier, { hotes: [], repos: 200, description: { meta: { id: 'isolee', name: 'Isolée' }, methodes: ['pid'] } });
    fs.appendFileSync(fichier, '\nmodule.exports.pid = async () => process.pid;');
    const un = await r.pid();
    assert.equal(await r.pid(), un, 'le même tant qu’on s’en sert');
    await new Promise((f) => setTimeout(f, 700));
    assert.throws(() => process.kill(un, 0), { code: 'ESRCH' });
    assert.notEqual(await r.pid(), un);
    r._arreter();
});
