// SRC-13 : le moteur des extensions Mihon, de l'archive à l'arrêt, avec un faux
// Suwayomi emballé comme le vrai. Le vrai est essayé par .github/workflows/moteur-mihon.yml.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-moteur-'));
process.env.INKO_REGLAGES_DIR = path.join(TMP, 'reglages');
process.env.INKO_MOTEUR_MIHON_DIR = path.join(TMP, 'moteur');
const S = require('../lib/mes-serveurs');
const M = require('../lib/moteur-mihon');
const loader = require('../extensions/loader');
const { ACTIONS, fini, forcer, enfant } = M._internes;
// Le faux Java est un script : il faut un shell.
const saute = process.platform === 'win32' ? 'faux Java écrit pour un shell' : false;

const FAUX = `
const http = require('http');
const v = (k, l) => (l.find((a) => a.startsWith('-Dsuwayomi.tachidesk.config.server.' + k + '=')) || '').split('=')[1];
const args = process.argv.slice(2), secret = v('authPassword', [process.env.JDK_JAVA_OPTIONS || '']);
if (args.join(' ').includes(secret)) process.exit(3);
if (v('kcefEnabled', args) !== 'false' || v('ip', args) !== '127.0.0.1') process.exit(4);
const attendu = 'Basic ' + Buffer.from('inko:' + secret).toString('base64');
const depots = [], paquets = [
  { pkgName: 'ext.fr.un', name: 'Tachiyomi: Site Un', lang: 'fr', contentWarning: 'SAFE', langues: ['fr'] },
  { pkgName: 'ext.all.deux', name: 'Site Deux', lang: 'all', contentWarning: 'MIXED', langues: ['all', 'fr', 'en', 'de', 'pt-BR'] },
  { pkgName: 'ext.de.trois', name: 'Site Trois', lang: 'de', contentWarning: 'NSFW', langues: ['de'] },
].map((p) => ({ ...p, versionName: '1.4.2', iconUrl: '/api/v1/extension/icon/' + p.pkgName, isInstalled: false, hasUpdate: false, isObsolete: false, storeIndexUrl: 'https://depot.exemple/index.pb' }));
const sources = () => paquets.filter((p) => p.isInstalled).flatMap((p) => p.langues.map((l) => ({ id: String(paquets.indexOf(p) * 100 + p.langues.indexOf(l) + 1), displayName: p.name + ' ' + l, lang: l, isNsfw: p.contentWarning !== 'SAFE', supportsLatest: true, contentWarning: p.contentWarning, extension: { pkgName: p.pkgName } })));
http.createServer((q, r) => {
  if (q.headers.authorization !== attendu) { r.writeHead(401); return r.end(); }
  if (/\\/icon\\//.test(q.url)) { r.writeHead(200, { 'content-type': 'image/png' }); return r.end('image'); }
  let corps = ''; q.on('data', (d) => { corps += d; }); q.on('end', () => {
    const { query, variables: x } = JSON.parse(corps);
    const vus = () => (depots.length ? paquets : []);
    let data, errors;
    if (/aboutServer/.test(query)) data = { aboutServer: { version: 'faux' } };
    else if (/addExtensionStore/.test(query)) { if (!/depot\\.exemple/.test(x.i.indexUrl)) errors = [{ message: /panne/.test(x.i.indexUrl) ? 'HTTP error 503' : 'HTTP error 404' }]; else { depots.push({ name: 'Dépôt d’essai', indexUrl: x.i.indexUrl, signingKey: 'ab12' }); data = { addExtensionStore: {} }; } }
    else if (/removeExtensionStore/.test(query)) { depots.length = 0; data = { removeExtensionStore: {} }; }
    else if (/fetchExtensions/.test(query)) data = { fetchExtensions: { extensions: vus(), extensionStores: depots } };
    else if (/updateExtensions/.test(query)) { const l = vus().filter((p) => x.i.ids.includes(p.pkgName)); for (const p of l) p.isInstalled = !!x.i.patch.install || (p.isInstalled && !x.i.patch.uninstall); data = { updateExtensions: { extensions: l } }; }
    else if (/extensions \\{/.test(query)) data = { extensions: { nodes: vus() }, extensionStores: { nodes: depots } };
    else data = { sources: { nodes: sources() } };
    r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ data, errors }));
  });
}).listen(+v('port', args), '127.0.0.1');
`;

async function appeler(route, corps, params = {}, query = {}) {
    let statut = 200, rendu;
    const res = { status(n) { statut = n; return this; }, json(x) { rendu = x; return this; } };
    await route({ body: corps, params, query }, res, (e) => { throw e; });
    return { statut, ...rendu };
}
const vivant = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return false; } };

let srv, paquet, octets, id, iconeSignee;
before(async () => {
    const racine = path.join(TMP, 'Suwayomi-Server-faux');
    for (const d of ['jre/bin', 'bin', 'electron']) fs.mkdirSync(path.join(racine, d), { recursive: true });
    fs.writeFileSync(path.join(racine, 'electron', 'gros'), 'inutile');
    fs.writeFileSync(path.join(racine, 'bin', 'Suwayomi-Server.jar'), FAUX);
    fs.writeFileSync(path.join(racine, 'jre', 'bin', 'java'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(TMP, 'faux.js')}" "$@"\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(TMP, 'faux.js'), FAUX);
    execFileSync('tar', ['-czf', path.join(TMP, 'a.tgz'), '-C', TMP, 'Suwayomi-Server-faux']);
    octets = fs.readFileSync(path.join(TMP, 'a.tgz'));
    srv = http.createServer((q, r) => { r.writeHead(200); r.end(octets); });
    await new Promise((f) => srv.listen(0, '127.0.0.1', f));
    paquet = { url: `http://127.0.0.1:${/** @type {any} */ (srv.address()).port}/a.tgz`, taille: octets.length, sha256: crypto.createHash('sha256').update(octets).digest('hex') };
});
after(async () => { await M.arreter(); await new Promise((f) => srv.close(f)); fs.rmSync(TMP, { recursive: true, force: true }); });

test('un fichier qui n’est pas celui attendu est effacé sans être ouvert', { skip: saute }, async () => {
    forcer({ ...paquet, sha256: '0'.repeat(64) }, 20_000);
    ACTIONS.installer(); await fini();
    assert.equal(M.publier().phase, 'erreur');
    assert.match(M.publier().erreur, /pas celui attendu/);
    assert.deepEqual(fs.readdirSync(process.env.INKO_MOTEUR_MIHON_DIR), [], 'rien ne reste sur le disque');
    assert.equal(S.interne(), null);
});

test('installé en un clic : téléchargé, lancé, branché', { skip: saute }, async () => {
    forcer(paquet);
    ACTIONS.installer();
    assert.throws(() => ACTIONS.installer(), /déjà en cours/);
    await fini();
    const e = M.publier();
    assert.deepEqual([e.phase, e.erreur], ['pret', '']);
    id = e.serveur;
    assert.match(id, /^srv[0-9a-f]{6}$/);
    assert.ok(!fs.existsSync(path.join(process.env.INKO_MOTEUR_MIHON_DIR, M.VERSION, 'electron')), 'le navigateur livré avec n’est pas gardé');
    const { serveurs } = await appeler(S.lister);
    assert.deepEqual(serveurs.map((s) => [s.nom, s.interne, s.sources]), [['Extensions Mihon', true, 0]]);
    assert.ok(!loader.getAll().some((s) => s.id === id), 'sa bibliothèque vide n’est pas une source');
    assert.equal((await appeler(S.oublier, {}, { id })).statut, 409, 'il se retire depuis son propre bouton');
});

test('un dépôt s’ajoute, et ses extensions se proposent', { skip: saute }, async () => {
    assert.match((await appeler(S.extensionsDepot, { url: 'http://depot.exemple/index.pb' }, { id })).error, /https/);
    assert.match((await appeler(S.extensionsDepot, { url: 'https://ailleurs.exemple/' }, { id })).error, /Aucun dépôt/);
    assert.match((await appeler(S.extensionsDepot, { url: 'https://panne.exemple/index.pb' }, { id })).error, /ne répond pas/, 'un site en panne n’est pas une mauvaise adresse');
    const r = await appeler(S.extensionsDepot, { url: 'https://depot.exemple/index.pb' }, { id });
    assert.deepEqual(r.depots, [{ nom: 'Dépôt d’essai', url: 'https://depot.exemple/index.pb', cle: 'ab12' }]);
    assert.deepEqual(r.extensions.map((x) => [x.nom, x.lang, x.contenu, x.installee]), [['Site Deux', 'multi', 'mixte', false], ['Site Trois', 'de', 'adulte', false], ['Site Un', 'fr', 'sur', false]]);
    iconeSignee = r.extensions[0].icone;
    assert.match(r.extensions[0].icone, new RegExp(`^https://${id}\\.inko\\.invalid/.*inko=`), 'l’icône passe par le hub');
});

test('installer une extension met ses sources dans le catalogue, dans les bonnes langues', { skip: saute }, async () => {
    const r = await appeler(S.extensionsAgir, { ids: ['ext.fr.un', 'ext.all.deux', 'ext.de.trois'], action: 'installer', langues: ['fr', 'pt'] }, { id });
    assert.equal(r.ajoutees.length, 5, r.ajoutees.join());
    const vues = loader.manifest().filter((s) => s.id.startsWith(id));
    assert.deepEqual(vues.map((s) => [s.lang, s.contenu]).sort(), [['de', 'adulte'], ['fr', 'mixte'], ['fr', 'sur'], ['multi', 'mixte'], ['pt-BR', 'mixte']]);
    assert.ok(vues.every((s) => s.description === 'Par les extensions Mihon.'));
    await appeler(S.extensionsAgir, { ids: ['ext.all.deux'], action: 'retirer' }, { id });
    assert.equal(loader.manifest().filter((s) => s.id.startsWith(id)).length, 2);
    assert.equal((await appeler(S.extensionsAgir, { ids: ['../x'], action: 'installer' }, { id })).statut, 400);
    assert.equal((await appeler(S.extensionsAgir, { ids: ['ext.inconnue'], action: 'installer' }, { id })).statut, 404);
    assert.equal((await appeler(S.extensions, null, { id: 'srv000000' })).statut, 404);
});

test('arrêté puis relancé : mêmes sources, même identifiant', { skip: saute }, async () => {
    const pid = enfant().pid;
    await ACTIONS.arreter();
    assert.equal(vivant(pid), false);
    assert.equal(M.publier().phase, 'arrete');
    assert.equal(loader.manifest().filter((s) => s.id.startsWith(id)).length, 0);
    // Une page déjà ouverte demande ses images pendant le démarrage : elles attendent, sans échouer.
    ACTIONS.installer();
    assert.notEqual(M.publier().phase, 'pret');
    const icone = await S.telechargerImage(iconeSignee);
    assert.equal(M.publier().phase, 'pret');
    assert.equal(icone.toString(), 'image');
    await fini();
    assert.equal(M.publier().serveur, id);
    assert.equal(S.interne().sources.length, 2);
});

test('Inko tué net : le moteur ne reste pas en mémoire', { skip: saute }, async () => {
    // Ce qui arrive sous Windows : le canal se ferme sans un message.
    const g = enfant();
    const moteur = +execFileSync('pgrep', ['-P', String(g.pid)]).toString().trim();
    assert.ok(vivant(moteur));
    const parti = new Promise((ok) => g.once('exit', ok));
    g.disconnect();
    await parti;
    assert.equal(vivant(moteur), false);
});

test('retiré : le programme s’efface, les réglages des sources restent', { skip: saute }, async () => {
    await ACTIONS.retirer();
    assert.equal(M.publier().phase, 'absent');
    assert.ok(fs.existsSync(path.join(process.env.INKO_MOTEUR_MIHON_DIR, 'donnees')));
    assert.equal(S.interne().id, id);
    assert.deepEqual((await appeler(S.lister)).serveurs, []);
});

test('chaque ordinateur a son paquet, et chaque paquet son empreinte', () => {
    for (const p of Object.values(M.PAQUETS)) {
        assert.match(p.sha256, /^[0-9a-f]{64}$/);
        assert.ok(p.taille > 1e8);
        assert.match(M.adressePaquet(p), /^https:\/\/github\.com\/Suwayomi\/Suwayomi-Server\/releases\/download\/v[\d.]+\/Suwayomi-Server-v/);
    }
});
