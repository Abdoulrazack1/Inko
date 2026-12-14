// ============================================================
// test/unit/depot/reference-api.test.js — DOC-09 : la référence de l'API,
// lisible par un humain, depuis l'OpenAPI généré.
// ------------------------------------------------------------
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const racine = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(racine, ...p), 'utf8');
function charger() {
    const window = { MH: { esc: (s) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`) } };
    const document = { readyState: 'loading', addEventListener() {} };
    new Function('window', 'document', 'location', lire('web', 'assets', 'js', 'reference-api.js'))(window, document, { hash: '' });
    return window.MH.referenceApi;
}

test('chaque opération de l’OpenAPI généré devient une ligne, triée par famille', () => {
    const { operations } = charger();
    const doc = JSON.parse(lire('server', 'openapi.json'));
    const ops = operations(doc);
    const attendu = Object.values(doc.paths).reduce((n, m) => n + Object.keys(m).length, 0);
    assert.strictEqual(ops.length, attendu, 'aucune route perdue');
    const familles = ops.map(o => o.famille);
    assert.deepStrictEqual(familles, [...familles].sort((a, b) => a.localeCompare(b)));
    const opds = ops.find(o => o.chemin === '/opds' && o.methode === 'GET');
    assert.ok(opds, 'les routes récentes y sont');
    assert.ok(ops.every(o => ['aucune', 'optionnelle', 'session', 'admin'].includes(o.acces)), 'un niveau d’accès connu partout');
});

test('le résumé générique « GET /chemin » n’est pas répété', () => {
    const { operations } = charger();
    const [o] = operations({ paths: { '/health': { get: { summary: 'GET /health', tags: ['health'], 'x-auth': 'aucune' } } } });
    assert.strictEqual(o.resume, '');
    assert.strictEqual(o.acces, 'aucune');
});

test('filtres : mots (tous requis), famille, accès', () => {
    const { operations, filtrer } = charger();
    const ops = operations({ paths: {
        '/me/favorites': { get: { tags: ['me'], 'x-auth': 'session', summary: 'La bibliothèque' }, post: { tags: ['me'], 'x-auth': 'session' } },
        '/admin/users': { get: { tags: ['admin'], 'x-auth': 'admin', summary: 'Les comptes' } },
        '/health': { get: { tags: ['health'], 'x-auth': 'aucune' } },
    } });
    assert.strictEqual(filtrer(ops, { q: 'favorites' }).length, 2);
    assert.strictEqual(filtrer(ops, { q: 'post favorites' }).length, 1);
    assert.strictEqual(filtrer(ops, { q: 'BIBLIOTHÈQUE' }).length, 1, 'insensible à la casse, cherche dans le résumé');
    assert.strictEqual(filtrer(ops, { famille: 'admin' }).length, 1);
    assert.strictEqual(filtrer(ops, { acces: 'aucune' })[0].chemin, '/health');
    assert.strictEqual(filtrer(ops, {}).length, 4);
});

test('branchements : page, /api/docs, pied de page', () => {
    const page = lire('web', 'reference-api.html');
    assert.match(page, /<script src="assets\/js\/reference-api\.js"><\/script>/);
    assert.match(page, /<link rel="stylesheet" href="assets\/css\/reference-api\.css">/);
    assert.match(lire('server', 'routes', 'index.js'), /router\.get\('\/docs', \(_req, res\) => res\.redirect\(302, '\/reference-api\.html'\)\);/);
    assert.match(lire('web', 'assets', 'js', 'global.js'), /<li><a href="reference-api\.html">Référence de l’API<\/a><\/li>/);
    // Rien de chargé depuis un CDN : la CSP le refuse, et hors ligne il manque.
    assert.ok(!/https?:\/\//.test(page.replace(/<!-- meta:auto -->[\s\S]*?<!-- meta:auto -->/, '')), 'aucune ressource externe');
});

test('les résumés générés ne portent ni titre de section ni nom de contrôleur', () => {
    // `── Auth ────` nommait un GROUPE et se collait à la première route ;
    // `Auth.register` est déjà l'operationId. 141 résumés sur 169 en étaient.
    const doc = JSON.parse(lire('server', 'openapi.json'));
    const bruit = [];
    for (const [chemin, methodes] of Object.entries(doc.paths)) {
        for (const [m, op] of Object.entries(methodes)) {
            if (/[─═]{2,}/.test(op.summary || '') || /^[A-Z]\w*\.\w+$/.test(op.summary || '')) bruit.push(`${m} ${chemin} : ${op.summary}`);
        }
    }
    assert.deepStrictEqual(bruit, []);
});
