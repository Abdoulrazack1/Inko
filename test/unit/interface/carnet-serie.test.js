// FIC-15 : l'onglet « Carnet » de la fiche série — ordre des entrées.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('../../helpers/dom');

const RACINE = path.join(__dirname, '..', '..', '..');

function entrees(...a) {
    const w = loadScripts(['serie-carnet.js']);
    return [...w.MHCarnetSerie.entrees(...a)].map((e) => ({ ...e }));
}

test('épinglées, puis la série entière, puis les chapitres dans l’ordre de lecture', () => {
    const r = entrees([
        { id: 1, mangaId: 'm', chapterId: 'c10', chapterNum: 10, body: 'dix', createdAt: '2026-01-01' },
        { id: 2, mangaId: 'm', chapterId: null, body: 'série', createdAt: '2026-01-02' },
        { id: 3, mangaId: 'm', chapterId: 'c2', chapterNum: '2', body: 'deux', createdAt: '2026-01-03' },
        { id: 4, mangaId: 'm', chapterId: 'c10', chapterNum: 10, body: 'épinglée', createdAt: '2026-01-04', pinned: true },
    ], [{ mangaId: 'm', chapterId: 'c10', chapterNum: '10', label: 'signet', at: 5 }], 'm');
    assert.deepStrictEqual(r.map((e) => e.texte), ['épinglée', 'série', 'deux', 'signet', 'dix']);
    assert.strictEqual(r[3].type, 'signet');
});

test('à chapitre égal, les notes gardent l’ordre où on les a écrites ; sans numéro, en dernier', () => {
    const r = entrees([
        { id: 1, mangaId: 'm', chapterId: 'c1', chapterNum: 1, body: 'b', createdAt: '2026-02-02' },
        { id: 2, mangaId: 'm', chapterId: 'cx', chapterNum: null, body: 'sans numéro', createdAt: '2026-01-01' },
        { id: 3, mangaId: 'm', chapterId: 'c1', chapterNum: 1, body: 'a', createdAt: '2026-02-01' },
    ], [], 'm');
    assert.deepStrictEqual(r.map((e) => e.texte), ['a', 'b', 'sans numéro']);
});

test('les entrées d’une autre série et les signets sans chapitre sont écartés', () => {
    const r = entrees(
        [{ id: 1, mangaId: 'autre', chapterId: 'c1', body: 'x' }, null],
        [{ mangaId: 'autre', chapterId: 'c1' }, { mangaId: 'm' }, { mangaId: 'm', chapterId: 'c4', chapterNum: 'abc' }],
        'm');
    assert.strictEqual(r.length, 1);
    assert.strictEqual(r[0].chapitre, null);
});

test('l’onglet est branché sur la fiche, et le module chargé avant elle', () => {
    const serie = fs.readFileSync(path.join(RACINE, 'web', 'assets', 'js', 'serie.js'), 'utf8');
    assert.match(serie, /key: 'carnet'/);
    assert.match(serie, /MHCarnetSerie\.rendre\(/);
    const html = fs.readFileSync(path.join(RACINE, 'web', 'serie.html'), 'utf8');
    assert.ok(html.indexOf('serie-carnet.js') > 0 && html.indexOf('serie-carnet.js') < html.indexOf('assets/js/serie.js'));
});
