// SRC-02 : dépôts d'extensions tiers — signature obligatoire, clé retenue,
// mises à jour liées au dépôt d'origine. Éprouvé contre un vrai serveur http
// local, qui sert un dépôt fabriqué par scripts/extensions/publier-depot.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

process.env.NODE_ENV = 'test';
const reglages = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-depots-'));
process.env.INKO_REGLAGES_DIR = reglages;
const D = require('../lib/depots-extensions');
const ID = 'essai-depot-tiers';
const RUNTIME = path.join(__dirname, '..', 'extensions', ID);
const SCRIPT = path.join(__dirname, '..', '..', 'scripts', 'extensions', 'publier-depot.js');

const depot = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-depot-servi-'));
const cles = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-depot-cle-'));
const code = (v) => `module.exports = { id: '${ID}', name: 'Essai', version: '${v}', lang: 'fr', baseUrl: 'https://exemple.test', hotes: ['api.exemple.test', 'pas un hote'], async search() { return { results: [] }; }, async popular() { return { results: [] }; }, async latest() { return { results: [] }; }, async getManga(id) { return { id, title: 'T' }; }, async getChapters() { return []; }, async getPages() { return { pages: [] }; } };\n`;
function publier(v, cle = path.join(cles, 'depot-cle-privee.pem')) {
    fs.mkdirSync(path.join(depot, ID), { recursive: true });
    fs.writeFileSync(path.join(depot, ID, 'index.js'), code(v));
    delete require.cache[require.resolve(path.join(depot, ID, 'index.js'))];
    return execFileSync(process.execPath, [SCRIPT, depot, '--nom', 'Dépôt d’essai', '--cle', cle], { encoding: 'utf8' });
}

let serveur, URL_DEPOT;
test.before(async () => {
    execFileSync(process.execPath, [SCRIPT, '--generer', cles]);
    serveur = http.createServer((req, res) => {
        const f = path.join(depot, decodeURIComponent(req.url.split('?')[0]));
        if (!f.startsWith(depot) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
        res.end(fs.readFileSync(f));
    });
    await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
    URL_DEPOT = `http://127.0.0.1:${serveur.address().port}`;
});
test.after(() => {
    serveur.close();
    for (const d of [reglages, depot, cles, RUNTIME]) fs.rmSync(d, { recursive: true, force: true });
});

const cmpVer = (a, b) => a.localeCompare(b, undefined, { numeric: true });

test('une adresse doit être en https (ou locale) et sans identifiants', () => {
    assert.throws(() => D.normaliserUrl('http://exemple.org/depot'), /https/);
    assert.throws(() => D.normaliserUrl('https://moi:secret@exemple.org'), /identifiants/);
    assert.throws(() => D.normaliserUrl('ftp://exemple.org'), /https/);
    assert.strictEqual(D.normaliserUrl('https://exemple.org/inko/?x=1#y'), 'https://exemple.org/inko');
    assert.strictEqual(D.normaliserUrl('http://127.0.0.1:8080/'), 'http://127.0.0.1:8080');
});

test('aperçu, ajout contre la clé vue, installation signée, puis mise à jour depuis le même dépôt', async () => {
    const sortie = publier('1.0.0');
    const ap = await D.apercu(URL_DEPOT);
    assert.strictEqual(ap.nom, 'Dépôt d’essai');
    assert.match(sortie, new RegExp(ap.empreinteCle), 'le script et Inko montrent la même empreinte');
    assert.deepStrictEqual(ap.extensions.map((e) => [e.id, e.version, e.conflit]), [[ID, '1.0.0', null]]);
    assert.deepStrictEqual(ap.extensions[0].hotes, ['api.exemple.test'], 'SRC-01 : les sites déclarés sont montrés, nettoyés');

    await assert.rejects(D.ajouter(URL_DEPOT, 'abcd abcd'), (e) => e.code === 'CLE_CHANGEE');
    await D.ajouter(URL_DEPOT, ap.empreinteCle);
    await assert.rejects(D.ajouter(URL_DEPOT, ap.empreinteCle), (e) => e.code === 'DEPOT_EXISTANT');

    let e = await D.etat([], cmpVer);
    assert.deepStrictEqual(e.nouvelles.map((n) => n.id), [ID]);
    const r = await D.installer(ID);
    assert.strictEqual(r.version, '1.0.0');
    assert.deepStrictEqual(D.origine(ID).hotes, ['api.exemple.test'], 'SRC-01 : retenus à l’installation');
    assert.ok(fs.existsSync(path.join(RUNTIME, 'index.js')));
    assert.strictEqual(D.integrite(ID, path.join(RUNTIME, 'index.js')), null);
    assert.deepStrictEqual(D.liste()[0].installees, [ID]);

    publier('1.1.0');
    e = await D.etat([{ id: ID, version: '1.0.0', name: 'Essai' }], cmpVer);
    assert.deepStrictEqual(e.misesAJour.map((m) => [m.id, m.latest]), [[ID, '1.1.0']]);
    assert.strictEqual((await D.installer(ID)).version, '1.1.0');

    // Modifiée après coup : le chargeur la refuserait.
    fs.appendFileSync(path.join(RUNTIME, 'index.js'), '// ajout\n');
    assert.match(D.integrite(ID, path.join(RUNTIME, 'index.js')), /empreinte différente/);
});

test('SRC-01 : le chargeur isole l’extension venue du dépôt, l’officielle reste dans le serveur', async () => {
    await D.installer(ID);   // le test précédent l'a modifiée : on la remet
    const L = require('../extensions/loader');
    L.reload();
    try {
        const src = L.get(ID);
        assert.ok(src, 'chargée');
        assert.strictEqual(src.isolee, true);
        assert.deepStrictEqual(src.hotesDeclares, ['api.exemple.test']);
        assert.deepStrictEqual(await src.search({ q: 'x' }), { results: [] });
        const m = L.manifest().find((x) => x.id === ID);
        assert.deepStrictEqual([m.isolee, m.hotes], [true, ['api.exemple.test']]);
        const officielle = L.getAll().find((x) => L.estOfficielle(x.id));
        if (officielle) assert.ok(!officielle.isolee);
    } finally { L.reload(); }
});

test('un code changé sans nouvelle signature est refusé', async () => {
    fs.writeFileSync(path.join(depot, ID, 'index.js'), code('1.2.0') + '// injecté\n');
    await assert.rejects(D.installer(ID), (e) => e.code === 'EMPREINTE_INVALIDE');
    fs.writeFileSync(path.join(depot, 'hashes.json.sig'), crypto.randomBytes(64).toString('base64'));
    await assert.rejects(D.installer(ID), (e) => e.code === 'SIGNATURE_INVALIDE');
});

test('une clé de dépôt qui change bloque ses mises à jour', async () => {
    const autre = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-depot-cle2-'));
    try {
        execFileSync(process.execPath, [SCRIPT, '--generer', autre]);
        publier('1.3.0', path.join(autre, 'depot-cle-privee.pem'));
        await assert.rejects(D.installer(ID), (e) => e.code === 'CLE_CHANGEE');
        const e = await D.etat([{ id: ID, version: '1.1.0', name: 'Essai' }], cmpVer);
        assert.strictEqual(e.misesAJour.length, 0);
        assert.strictEqual(e.erreurs[0].code, 'CLE_CHANGEE');
    } finally { fs.rmSync(autre, { recursive: true, force: true }); }
});

test('une extension officielle ne se remplace jamais depuis un dépôt', async () => {
    assert.strictEqual(await D.installer('mangadex'), null);
});

test('retirer le dépôt garde l’extension, sans mises à jour', async () => {
    D.retirer(URL_DEPOT);
    assert.deepStrictEqual(D.liste(), []);
    assert.deepStrictEqual(D.depotDe(ID), { url: URL_DEPOT, nom: null, retire: true });
    await assert.rejects(D.installer(ID), (e) => e.code === 'DEPOT_ABSENT');
});
