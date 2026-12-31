// Une source officielle ne doit pas disparaître après une mise à jour : ni
// d'Inko (la copie devient plus ancienne que la référence), ni de la source
// elle-même (la copie devient plus récente).
'use strict';
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const S = require('../lib/sources-livrees');

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
let dossier, livrees, copies, appdata;
const poser = (racine, id, texte) => { fs.mkdirSync(path.join(racine, id), { recursive: true }); fs.writeFileSync(path.join(racine, id, 'index.js'), texte); };
const lire = (id, nom = 'index.js') => fs.readFileSync(path.join(copies, id, nom), 'utf8');
const livrer = (id, texte, version, empreinte = sha(texte)) => {
    poser(livrees, id, texte);
    fs.writeFileSync(path.join(livrees, 'hashes.json'), JSON.stringify({ [id]: empreinte }));
    fs.writeFileSync(path.join(livrees, 'versions.json'), JSON.stringify({ [id]: version }));
};
beforeEach(() => {
    dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-livrees-'));
    livrees = path.join(dossier, 'livrees'); copies = path.join(dossier, 'copies');
    fs.mkdirSync(livrees); fs.mkdirSync(copies);
    appdata = process.env.APPDATA; process.env.APPDATA = path.join(dossier, 'appdata');
});
afterEach(() => {
    if (appdata === undefined) delete process.env.APPDATA; else process.env.APPDATA = appdata;
    fs.rmSync(dossier, { recursive: true, force: true });
});

test('Inko mis à jour : la copie périmée est remplacée, l’ancienne gardée à côté', () => {
    livrer('demo', 'nouvelle', '1.1.0'); poser(copies, 'demo', 'ancienne');
    assert.deepStrictEqual(S.rafraichir(livrees, copies), ['demo']);
    assert.equal(lire('demo'), 'nouvelle');
    assert.equal(lire('demo', 'index.js.ancienne'), 'ancienne');
    assert.deepStrictEqual(S.rafraichir(livrees, copies), [], 'rien à refaire au démarrage suivant');
});

test('source mise à jour depuis Inko : reconnue et gardée, jusqu’à ce que l’app livre au moins la même version', () => {
    livrer('demo', 'livrée', '1.1.0'); poser(copies, 'demo', 'du dépôt');
    S.noter('demo', sha('du dépôt'), '1.2.0');
    assert.equal(S.reconnue('demo', sha('du dépôt')), true);
    assert.equal(S.reconnue('demo', sha('autre chose')), false);
    assert.deepStrictEqual(S.rafraichir(livrees, copies), []);
    livrer('demo', 'livrée ensuite', '1.2.0');
    assert.deepStrictEqual(S.rafraichir(livrees, copies), ['demo']);
    assert.equal(lire('demo'), 'livrée ensuite');
});

test('référence elle-même altérée, source absente ou désinstallée du disque : rien n’est copié', () => {
    livrer('demo', 'altérée', '1.1.0', sha('la vraie')); poser(copies, 'demo', 'ancienne');
    assert.deepStrictEqual(S.rafraichir(livrees, copies), []);
    assert.equal(lire('demo'), 'ancienne');
    fs.rmSync(path.join(copies, 'demo'), { recursive: true });
    assert.deepStrictEqual(S.rafraichir(livrees, copies), []);
    assert.equal(fs.existsSync(path.join(copies, 'demo')), false);
});

test('cmpVer : compare nombre par nombre', () => {
    assert.ok(S.cmpVer('1.10.0', '1.9.9') > 0);
    assert.ok(S.cmpVer('1.2', '1.2.1') < 0);
    assert.equal(S.cmpVer('1.2.0', '1.2'), 0);
});

test('au démarrage, une source officielle périmée est remise à jour puis chargée', () => {
    // Une copie du serveur réduite à ce que lit le chargeur : le dépôt n'est pas touché.
    const racine = path.join(__dirname, '..', '..');
    const app = path.join(dossier, 'app');
    fs.cpSync(path.join(racine, 'extensions-community'), path.join(app, 'extensions-community'), { recursive: true });
    fs.cpSync(path.join(racine, 'server', 'lib'), path.join(app, 'server', 'lib'), { recursive: true });
    fs.mkdirSync(path.join(app, 'web', 'assets', 'js'), { recursive: true });
    fs.copyFileSync(path.join(racine, 'web', 'assets', 'js', 'romans-regles.js'), path.join(app, 'web', 'assets', 'js', 'romans-regles.js'));
    fs.mkdirSync(path.join(app, 'server', 'extensions', 'mangadex'), { recursive: true });
    fs.copyFileSync(path.join(racine, 'server', 'extensions', 'loader.js'), path.join(app, 'server', 'extensions', 'loader.js'));
    const copie = path.join(app, 'server', 'extensions', 'mangadex', 'index.js');
    fs.writeFileSync(copie, fs.readFileSync(path.join(racine, 'extensions-community', 'mangadex', 'index.js'), 'utf8') + '\n// version d’avant\n');
    const charger = () => execFileSync(process.execPath, ['-e', 'console.log("ids=" + require("./server/extensions/loader").getAll().map((s) => s.id).join())'], {
        cwd: app, encoding: 'utf8',
        env: { ...process.env, EXT_ALLOW_MODIFIED: '', NODE_PATH: [path.join(racine, 'server', 'node_modules'), process.env.NODE_PATH || ''].join(path.delimiter) },
    });
    const empreintes = JSON.parse(fs.readFileSync(path.join(racine, 'extensions-community', 'hashes.json'), 'utf8'));
    assert.match(charger(), /ids=.*mangadex/);
    assert.equal(sha(fs.readFileSync(copie)), empreintes.mangadex);

    // Puis mise à jour depuis la page Sources : plus récente que l'app, et chargée.
    const recente = fs.readFileSync(copie, 'utf8') + '\n// version d’après\n';
    fs.writeFileSync(copie, recente);
    S.noter('mangadex', sha(recente), '99.0.0');
    assert.match(charger(), /ids=.*mangadex/);
    assert.equal(fs.readFileSync(copie, 'utf8'), recente);
});
