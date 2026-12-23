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

test('chaque opération de l’OpenAPI généré devient une ligne, rangée par sujet', () => {
    const { operations } = charger();
    const doc = JSON.parse(lire('server', 'openapi.json'));
    const ops = operations(doc);
    const attendu = Object.values(doc.paths).reduce((n, m) => n + Object.keys(m).length, 0);
    assert.strictEqual(ops.length, attendu, 'aucune route perdue');
    // L'ordre des sujets est celui du document ; dans un sujet, lire vient avant écrire.
    const familles = [...new Set(ops.map(o => o.famille))];
    assert.deepStrictEqual(familles, doc.tags.map(t => t.name), 'chaque sujet, dans l’ordre, d’un seul tenant');
    const opds = ops.find(o => o.chemin === '/opds' && o.methode === 'GET');
    assert.ok(opds, 'les routes récentes y sont');
    // L'anglais vient du même fichier : une phrase chacune, sujets compris.
    const en = operations(doc, 'en');
    assert.strictEqual(en.find(o => o.chemin === '/me/lists' && o.methode === 'GET').resume, 'Your lists');
    assert.ok(en.every((o, i) => o.resume && o.resume !== ops[i].resume), 'aucune phrase laissée en français');
    assert.ok(doc.tags.every(t => t['x-en'].name && t['x-en'].description));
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
    assert.match(lire('web', 'assets', 'js', 'global.js'), /<a href="reference-api\.html">Référence de l’API<\/a>/);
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

test('UXD-113 : chaque route dit ce qu’elle fait, en une phrase qui se lit seule', () => {
    const doc = JSON.parse(lire('server', 'openapi.json'));
    const fautes = [];
    for (const [chemin, methodes] of Object.entries(doc.paths)) {
        for (const [m, op] of Object.entries(methodes)) {
            const s = op.summary || '';
            // Lue dans une recherche, la phrase n'a plus celle d'avant pour l'éclairer : « Les efface » ne dit rien.
            const pronom = /^(Les?|La|En|Lui|L’) ?(efface|change|marque|remet|archive|arrête|retire|révoque|modifie|supprime|réinstalle|désactive|active|ajoute|récupère|oublie|relit)\b/.test(s);
            if (!/^[A-ZÀÉÊÔŒ]/.test(s) || s.length > 90 || /[.—]$|\b[A-Z]{3}-\d+\b/.test(s) || pronom) fautes.push(`${m} ${chemin} : ${s}`);
        }
    }
    assert.deepStrictEqual(fautes, []);
});

test('la forme attendue vient des schémas du routeur, et se lit en français', () => {
    const { operations, dire, curl, essayable } = charger();
    const ops = operations(JSON.parse(lire('server', 'openapi.json')));
    const op = (m, c) => ops.find((o) => o.methode === m && o.chemin === c);
    const ajout = op('POST', '/me/favorites');
    assert.deepStrictEqual(ajout.corps.required, ['mangaId']);
    assert.deepStrictEqual(dire(ajout.corps.properties.mangaId), ['texte, 191 caractères au plus']);
    // Une forme nommée (`{ ...NOTE, page }`) et sur plusieurs lignes est lue en entier.
    const note = op('POST', '/me/notes').corps.properties;
    assert.ok(note.body && note.mangaId, 'les champs communs et les siens');
    assert.strictEqual(dire({ oneOf: [{ type: 'boolean' }, { type: 'array', maxItems: 3, items: { type: 'integer', minimum: 0, maximum: 1 } }] }).join(' '), 'vrai ou faux ou liste, 3 éléments au plus : entier de 0 à 1');
    assert.strictEqual(curl(ajout, 'https://hub.maison'), [
        'curl -X POST "https://hub.maison/api/v1/me/favorites"', '-H "Authorization: Bearer $JETON"',
        '-H "Content-Type: application/json"', `-d '{"mangaId":"…"}'`].join(' \\\n  '));
    assert.ok(!curl(op('GET', '/health'), 'https://h').includes('Authorization'));
    // On n'essaie d'ici que ce qui lit, sans paramètre, et rend du JSON.
    const essais = ops.filter(essayable);
    assert.ok(essais.length > 60);
    assert.ok(essais.every((o) => o.methode === 'GET' && !o.chemin.includes('{')));
    assert.ok(!essais.some((o) => ['/me/export', '/me/remote/stream', '/opds', '/img'].includes(o.chemin)));
});
