// DL-09 — la valise de voyage : quelles séries, quels chapitres, combien.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const lire = (f) => fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', f), 'utf8');

function monter() {
    const w = new JSDOM('<!doctype html>', { url: 'http://localhost/', runScripts: 'outside-only' }).window;
    w.eval(lire('valise.js'));
    return w.MHValise;
}
const js = (x) => JSON.parse(JSON.stringify(x));
const MO = 1048576;
const chap = (n, extra = {}) => ({ id: 'c' + n + (extra.lang || ''), chapter: String(n), ...extra });

test('candidates : en cours par lecture récente, puis « À lire », sans terminées ni romans', () => {
    const V = monter();
    const prog = {
        a: { chapter: '3', source: 'md', updatedAt: '2026-12-01' },
        b: { chapter: '10', source: 'md', updatedAt: '2026-12-19' },
        fini: { chapter: '50', source: 'md', updatedAt: '2026-12-18' },
        roman: { chapter: '2', source: 'ln', updatedAt: '2026-12-20' },
    };
    const favs = [
        { mangaId: 'b', title: 'Bêta', status: 'reading' },
        { mangaId: 'fini', title: 'Finie', status: 'completed' },
        { mangaId: 'p', title: 'Prévue', status: 'planned', source: 'md' },
        { mangaId: 'a', title: 'Alpha', status: 'planned', source: 'md' },
    ];
    const c = V.candidates(prog, favs, (s) => s === 'ln');
    assert.deepStrictEqual(js(c.map((x) => [x.mangaId, x.position, x.raison])), [
        ['b', 10, 'en cours'], ['a', 3, 'en cours'], ['p', -1, 'à lire'],
    ]);
    assert.strictEqual(c[0].titre, 'Bêta');
});

test('suivants : après la position, un par numéro, langue préférée, sans le déjà téléchargé', () => {
    const V = monter();
    const liste = [chap(1), chap(2), chap(3, { lang: 'en' }), chap(3, { lang: 'fr' }), chap(4), chap('x')];
    const r = V.suivants(liste, 1, new Set(['c4']), 'fr');
    assert.deepStrictEqual(js(r.map((c) => c.id)), ['c2', 'c3fr']);
});

test('remplir : à tour de rôle, sans dépasser la taille moins la marge', () => {
    const V = monter();
    const serie = (id, n) => ({ mangaId: id, titre: id, poids: 10 * MO, chapitres: Array.from({ length: n }, (_, i) => chap(i + 1)) });
    // 100 Mo à 95 % → 9 chapitres de 10 Mo.
    const plan = V.remplir([serie('a', 20), serie('b', 20), serie('c', 20), serie('d', 20)], 100 * MO);
    assert.strictEqual(plan.chapitres, 9);
    assert.ok(plan.octets <= 95 * MO);
    // Premier tour : 2 + 2 + 2 + 1 = 7, second tour : a reprend deux chapitres.
    assert.deepStrictEqual(js(plan.parSerie.map((s) => [s.mangaId, s.chapitres.length])), [['a', 4], ['b', 2], ['c', 2], ['d', 1]]);
    assert.strictEqual(plan.parSerie[0].de, '1');
    assert.strictEqual(plan.parSerie[0].a, '4');
});

test('remplir : une série courte laisse la place aux autres', () => {
    const V = monter();
    const plan = V.remplir([
        { mangaId: 'a', poids: MO, chapitres: [chap(1)] },
        { mangaId: 'b', poids: MO, chapitres: Array.from({ length: 50 }, (_, i) => chap(i + 1)) },
    ], 10 * MO);
    assert.deepStrictEqual(js(plan.parSerie.map((s) => s.chapitres.length)), [1, 8]);
});

test('remplir : rien à prendre, valise vide', () => {
    const V = monter();
    const plan = V.remplir([{ mangaId: 'a', poids: MO, chapitres: [] }], 10 * MO);
    assert.strictEqual(plan.chapitres, 0);
    assert.deepStrictEqual(js(plan.parSerie), []);
});

test('versFile : le format de la file de téléchargement', () => {
    const V = monter();
    const plan = V.remplir([{ mangaId: 'a', source: 'md', titre: 'Alpha', cover: 'c.jpg', poids: MO, chapitres: [chap(5)] }], 10 * MO);
    assert.deepStrictEqual(js(V.versFile(plan)), [{ chapterId: 'c5', mangaId: 'a', chapterNum: '5', mangaTitle: 'Alpha', cover: 'c.jpg', source: 'md' }]);
});

test('taille : en Mo sous le Go, en Go au-delà', () => {
    const V = monter();
    assert.strictEqual(V.taille(300 * MO), '300 Mo');
    assert.strictEqual(V.taille(1536 * MO), '1,5 Go');
});
