// PER-01 / ARC-09 — le front livré est minifié ; les sources, jamais touchées.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..', '..');
const { minifierJs, minifierCss, minifierDossier, copier } = require('../../../scripts/build/build-web');
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8');

test('les noms de premier niveau survivent : les scripts se voient par la portée globale', () => {
    const r = minifierJs('// récit\nconst Partage = 1;\nfunction aider(valeurLongue) { return valeurLongue + Partage; }\n');
    assert.match(r, /\bPartage\b/);
    assert.match(r, /function aider\(/);
    assert.ok(!/récit|valeurLongue/.test(r));
});

test('un code illisible arrête le build', () => {
    assert.throws(() => minifierJs('const = ;'));
});

test('CSS : les replis pour les vieux WebView restent', () => {
    const r = minifierCss('/* récit */\n.a { height: 100vh; height: 100dvh; }');
    assert.match(r, /100vh/);
    assert.match(r, /100dvh/);
    assert.ok(!/récit/.test(r));
});

test('le dépôt entier : mêmes fichiers, plus légers, sources intactes', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-build-'));
    const avant = lire('web', 'assets', 'js', 'global.js');
    try {
        copier(dir);
        const b = minifierDossier(dir);
        assert.ok(b.js[1] < b.js[0] * 0.6, `JS ${b.js}`);
        assert.ok(b.css[1] < b.css[0] * 0.75, `CSS ${b.css}`);
        // Tout ce que le service worker précache existe dans le build.
        const sw = fs.readFileSync(path.join(dir, 'service-worker.js'), 'utf8');
        const precache = [...lire('web', 'service-worker.js').matchAll(/^ {4}'(\/[^']+)',$/gm)].map(m => m[1]);
        assert.ok(precache.length > 100);
        assert.deepStrictEqual(precache.filter(p => !fs.existsSync(path.join(dir, p))), []);
        const version = /CACHE_VERSION\s*=\s*'([^']+)'/.exec(lire('web', 'service-worker.js'))[1];
        assert.ok(sw.includes(version), 'la version du cache suit');
        assert.ok(!fs.existsSync(path.join(dir, 'assets', 'screenshots')), 'captures du README exclues');
        assert.strictEqual(lire('web', 'assets', 'js', 'global.js'), avant);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('refuse les sources comme cible, et un dossier sans front', () => {
    assert.throws(() => copier(RACINE), /refus/);
    assert.throws(() => copier(path.join(RACINE, '..')), /refus/);
    assert.throws(() => minifierDossier(path.join(RACINE, 'docs')), /aucun front/);
});

test('l’image Docker et l’app de bureau livrent le front minifié', () => {
    const docker = lire('Dockerfile');
    assert.match(docker, /RUN node scripts\/build\/build-web\.js --sortie \/frontend/);
    assert.match(docker, /COPY --from=web \/frontend\/ \/app\/frontend\//);
    assert.ok(!/COPY assets\/ \/app\/frontend/.test(docker), 'les sources ne sont plus copiées telles quelles');
    const prep = lire('desktop-tauri', 'prep.js');
    assert.ok(prep.indexOf('--sur-place') > prep.indexOf("robocopy(path.join(ROOT, 'web', 'assets')"), 'minifié après la copie');
    const release = lire('.github', 'workflows', 'release.yml');
    assert.ok(release.indexOf('npm ci --ignore-scripts') > 0
        && release.indexOf('npm ci --ignore-scripts') < release.indexOf('name: Build Tauri app'), 'esbuild installé avant prep.js');
});
