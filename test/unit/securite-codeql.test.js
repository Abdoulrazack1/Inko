// securite-codeql.test.js — garde-fous posés en traitant les alertes CodeQL.
//
// Chaque test verrouille une correction : sans lui, une réécriture future
// pourrait rouvrir la faille sans que rien ne le signale.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..');
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8');

test('le proxy d’images ne laisse plus curl suivre seul les redirections', () => {
    // Avec `-L`, seule la première adresse passait par le contrôle anti-SSRF :
    // une redirection vers 169.254.169.254 ou le réseau local était suivie.
    const src = lire('server', 'controllers', 'image.controller.js');
    const i = src.indexOf('function curlUneFois(');
    assert.notEqual(i, -1, 'curlUneFois doit exister');
    const corps = src.slice(i, src.indexOf('function fetchImage(', i));
    assert.ok(!/'-L'/.test(corps), 'curl ne doit pas suivre les redirections lui-même');
    assert.match(corps, /'--proto', '=http,https'/);
});

test('chaque redirection repasse par resolveSafeHost', () => {
    const src = lire('server', 'controllers', 'image.controller.js');
    const i = src.indexOf('function fetchImage(');
    const corps = src.slice(i, i + 2500);
    assert.match(corps, /for \(let saut = 0; saut <= MAX_REDIRECTIONS; saut\+\+\)/);
    assert.match(corps, /await resolveSafeHost\(suivante\.hostname\)/);
    assert.match(corps, /if \(!sur\.ok\) throw/);
});

test('la marque de curl -w ne commence pas par @ (sinon curl lit un fichier)', () => {
    const src = lire('server', 'controllers', 'image.controller.js');
    const m = src.match(/const MARQUE_CURL = '([^']+)'/);
    assert.ok(m, 'MARQUE_CURL doit exister');
    assert.ok(!m[1].startsWith('@'));
});

test('un plafond global protège toutes les routes de l’API', () => {
    const routes = lire('server', 'routes', 'index.js');
    const iUse = routes.indexOf('router.use(apiLimiter);');
    const iRoute = routes.search(/router\.(get|post|put|patch|delete)\s*\(/);
    assert.notEqual(iUse, -1, 'apiLimiter doit être monté');
    assert.ok(iUse < iRoute, 'le plafond doit précéder la première route');
});

test('le code d’appairage est tiré sans biais de modulo', () => {
    const src = lire('server', 'controllers', 'devices.controller.js');
    assert.match(src, /crypto\.randomInt\(ALPHABET\.length\)/);
    assert.ok(!/% ALPHABET\.length/.test(src));
});

test('le service worker compare les hôtes de couverture exactement', () => {
    // `endsWith('mangadex.network')` acceptait aussi « evilmangadex.network ».
    const src = lire('service-worker.js');
    assert.ok(!/endsWith\('mangadex\.network'\)/.test(src));
    assert.ok(!/endsWith\('royalroadcdn\.com'\)/.test(src));
    assert.match(src, /endsWith\('\.mangadex\.network'\)/);
});

test('l’import local refuse un chemin hors du dossier des imports', () => {
    const src = lire('server', 'controllers', 'local.controller.js');
    assert.match(src, /function cheminTeleverse\(p\)/);
    assert.match(src, /abs\.startsWith\(UPLOAD_ROOT \+ path\.sep\)/);
    assert.ok(!/req\.file\.path, \(\) => \{\}/.test(src), 'les suppressions passent par le chemin vérifié');
});
