// API-08 : le journal JSON-lignes du hub, et l'identifiant de requête.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.NODE_ENV = 'test';
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-journal-'));
process.env.INKO_LOG_DIR = dossier;

const journal = require('../lib/journal');
const { errorHandler } = require('../middleware/errorHandler');

const attendre = () => new Promise(r => setTimeout(r, 50));
test.after(() => { journal._internes._reinitialiser(); delete process.env.INKO_LOG_DIR; fs.rmSync(dossier, { recursive: true, force: true }); });

test('identifiant : repris s’il est sage, créé sinon', () => {
    assert.strictEqual(journal.identifiant('relais-1234abcd'), 'relais-1234abcd');
    for (const mauvais of [undefined, '', 'court', '<script>alert(1)</script>', 'a'.repeat(65), 'avec espace 123']) {
        assert.match(journal.identifiant(mauvais), /^[0-9a-f]{12}$/, String(mauvais));
    }
});

test('une ligne JSON par événement, relue la plus récente d’abord, filtrée par niveau', async () => {
    journal.ecrire('info', null, { rid: 'r1', route: '/me/favorites', statut: 200, vide: '', nul: null });
    journal.ecrire('avert', null, { rid: 'r2', route: '/me/favorites/:mangaId', statut: 404 });
    journal.ecrire('erreur', 'x'.repeat(5000), { rid: 'r3', statut: 500 });
    await attendre();
    const brut = fs.readFileSync(path.join(dossier, 'inko.jsonl'), 'utf8').trim().split('\n');
    assert.strictEqual(brut.length, 3);
    const premiere = JSON.parse(brut[0]);
    assert.deepStrictEqual(Object.keys(premiere).sort(), ['niveau', 'rid', 'route', 'statut', 't']);
    assert.strictEqual(journal.lire().map(l => l.rid).join(','), 'r3,r2,r1');
    assert.strictEqual(journal.lire({ niveau: 'avert' }).map(l => l.rid).join(','), 'r3,r2');
    assert.strictEqual(journal.lire({ n: 1 }).length, 1);
    assert.ok(journal.lire()[0].message.length <= 2001, 'message borné');
});

test('rotation : un seul fichier précédent, et la lecture continue dedans', async () => {
    const gros = 'y'.repeat(1900);
    const n = Math.ceil(journal._internes.TAILLE_MAX / 1900) + 20;   // une ligne < 2 000 octets
    for (let i = 0; i < n; i++) journal.ecrire('info', gros, { rid: 'g' + i });
    await attendre();
    const fichiers = fs.readdirSync(dossier).sort();
    assert.deepStrictEqual(fichiers, ['inko.1.jsonl', 'inko.jsonl']);
    const lus = journal.lire({ n: 50 });
    assert.strictEqual(lus.length, 50);
    assert.strictEqual(lus[0].rid, 'g' + (n - 1));
});

test('le middleware pose X-Request-Id et écrit le MOTIF de route, pas l’adresse', async () => {
    const ecoutes = {};
    const entetes = {};
    const req = { path: '/api/me/favorites/123', method: 'GET', get: () => undefined, route: { path: '/me/favorites/:mangaId' }, baseUrl: '/api', user: { id: 7 } };
    const res = { statusCode: 200, setHeader: (k, v) => { entetes[k] = v; }, on: (e, f) => { ecoutes[e] = f; } };
    const avant = console.log; console.log = () => {};
    try { journal.requete(req, res, () => {}); } finally { console.log = avant; }
    assert.match(entetes['X-Request-Id'], /^[0-9a-f]{12}$/);
    assert.strictEqual(req.rid, entetes['X-Request-Id']);
    ecoutes.finish();
    await attendre();
    const l = journal.lire({ n: 1 })[0];
    assert.strictEqual(l.rid, req.rid);
    assert.strictEqual(l.route, '/api/me/favorites/:mangaId');
    assert.strictEqual(l.user, 7);
    assert.ok(!JSON.stringify(l).includes('123'.padStart(4, '/')), 'pas l’identifiant de la série');
    // Hors /api : rien.
    let suivi = false;
    journal.requete({ path: '/accueil.html' }, res, () => { suivi = true; });
    assert.ok(suivi);
});

test('un 5xx renvoie sa référence et écrit le détail au journal', async () => {
    let statut = 0, corps = null;
    const res = { status(c) { statut = c; return this; }, json(b) { corps = b; return this; }, set() {} };
    const avant = console.error; console.error = () => {};
    try { errorHandler(new Error('connexion perdue vers 10.0.0.5'), { rid: 'abcdef123456', route: { path: '/me/stats' }, baseUrl: '/api' }, res, () => {}); }
    finally { console.error = avant; }
    assert.strictEqual(statut, 500);
    assert.strictEqual(corps.rid, 'abcdef123456');
    await attendre();
    const l = journal.lire({ n: 1 })[0];
    assert.strictEqual(l.rid, 'abcdef123456');
    assert.strictEqual(l.niveau, 'erreur');
    assert.strictEqual(l.route, '/api/me/stats');
    assert.match(l.message, /connexion perdue/);
    assert.ok(l.pile, 'le haut de la pile est gardé');
});

test('un 4xx ne porte pas de référence (rien à chercher dans le journal)', () => {
    let corps = null;
    const res = { status() { return this; }, json(b) { corps = b; return this; }, set() {} };
    errorHandler(Object.assign(new Error('Introuvable'), { status: 404 }), { rid: 'abcdef123456' }, res, () => {});
    assert.strictEqual(corps.rid, undefined);
});

test('branchements : app.js, route administrateur, .gitignore', () => {
    const racine = path.join(__dirname, '..');
    assert.match(fs.readFileSync(path.join(racine, 'app.js'), 'utf8'), /app\.use\(require\('\.\/lib\/journal'\)\.requete\)/);
    assert.match(fs.readFileSync(path.join(racine, 'routes', 'index.js'), 'utf8'),
        /router\.get \('\/instance\/journal',\s+auth\.authRequired, adminRequired, require\('\.\.\/lib\/journal'\)\.servir\)/);
    assert.match(fs.readFileSync(path.join(racine, '..', '.gitignore'), 'utf8'), /^server\/journaux\/\r?$/m);
    // Côté page : la référence voyage de la réponse à l'état d'erreur.
    const front = (f) => fs.readFileSync(path.join(racine, '..', 'web', 'assets', 'js', f), 'utf8');
    assert.match(front('api.js'), /err\.rid = res\.headers\?\.get\?\.\('X-Request-Id'\) \|\| data\?\.rid \|\| null;/);
    assert.match(front('global.js'), /reference: e\.rid \|\| undefined,/);
    assert.match(front('global.js'), /<div class="mh-vide-ref"><span>Référence<\/span> <code>\$\{esc\(reference\)\}<\/code><\/div>/);
    assert.match(front('diagnostic.js'), /API\.journalHub\(\{ n: 15, niveau: 'avert' \}\)/);
});
