// DL-01, DL-02, DL-03 — les règles, puis la file et le passage qui les appliquent.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const lire = (f) => fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', f), 'utf8');

function monter({ prefs = {}, reseau = 'wifi', modules = ['dl-regles.js'], prepa } = {}) {
    const w = new JSDOM('<!doctype html>', { url: 'http://localhost/', runScripts: 'outside-only' }).window;
    w.Storage = { getPref: (k) => prefs[k] };
    w.INKO_NATIF = { reseau: async () => ({ type: w.__reseau }) };
    w.__reseau = reseau;
    prepa?.(w);
    modules.forEach((m) => w.eval(lire(m)));
    return w;
}
const js = (x) => JSON.parse(JSON.stringify(x));
const souffler = () => new Promise((r) => setTimeout(r, 60));

test('plage horaire : la nuit passe minuit, la fin est exclue', () => {
    const { MHDl: R } = monter();
    assert.deepStrictEqual([21, 22, 3, 6, 7].map((h) => R.dansPlage('22-7', h)), [false, true, true, true, false]);
    assert.deepStrictEqual([8, 9, 17].map((h) => R.dansPlage('9-17', h)), [false, true, false]);
    assert.ok(R.dansPlage('', 12) && R.dansPlage('8-8', 3));
});

test('on ne bloque que sur ce qu’on sait : un PC muet télécharge', () => {
    const { MHDl: R } = monter(), tout = { wifi: true, secteur: true, plage: '' };
    assert.equal(R.obstacle(tout, { reseau: 'inconnu', secteur: null }, 12), '');
    assert.equal(R.obstacle(tout, { reseau: 'cellular', secteur: true }, 12), 'wifi');
    assert.equal(R.obstacle(tout, { reseau: 'wifi', secteur: false }, 12), 'secteur');
    assert.equal(R.obstacle({ ...tout, plage: '22-7' }, { reseau: 'wifi', secteur: true }, 12), 'plage');
});

test('après lecture : seulement ce qui est lu, jamais un signet', () => {
    const { MHDl: R } = monter(), ids = (n) => js(R.lusARetirer(metas, ctx, n)).map((m) => m.chapterId);
    const metas = [1, 2, 8, 9, 10].map((n) => ({ chapterId: 'c' + n, mangaId: 'A', chapterNum: n }));
    const ctx = { lus: new Set(['c1', 'c2', 'c8', 'c9']), positions: { A: 10 }, signets: new Set(['c2']) };
    assert.deepStrictEqual(ids(null), []);
    assert.deepStrictEqual(ids(0), ['c1', 'c8', 'c9']);
    assert.deepStrictEqual(ids(3), ['c1']);
});

test('séries suivies : une à une ou par catégorie', () => {
    const { MHDl: R } = monter();
    assert.equal(R.autoActif(), false);
    assert.equal(R.basculerSerie('A'), true);
    R.choisirCategories(['Train']);
    const favs = [{ mangaId: 'A' }, { mangaId: 'B', category: 'Train' }, { mangaId: 'C', category: 'Autre' }];
    assert.deepStrictEqual(js(R.seriesAuto(favs)).map((f) => f.mangaId), ['A', 'B']);
    assert.equal(R.basculerSerie('A'), false);
});

test('la file : un chapitre automatique attend le Wi-Fi, un chapitre demandé passe devant', async () => {
    const pris = [];
    const w = monter({ reseau: 'cellular', modules: ['dl-regles.js', 'dl-file.js'], prepa: (x) => {
        x.API = { mangas: { pages: async () => ({ pages: ['p'] }) } };
        x.Downloads = { download: async (i) => { pris.push(i.chapterId); } };
    } });
    w.DlFile.ajouter([{ chapterId: 'auto', auto: true }, { chapterId: 'main' }]);
    await souffler();
    assert.deepStrictEqual(pris, ['main']);
    assert.equal(w.DlFile.attente(), 'wifi');
    w.__reseau = 'wifi';
    w.DlFile.reessayer();
    await souffler();
    assert.deepStrictEqual(pris, ['main', 'auto']);
    assert.equal(w.DlFile.attente(), '');
    w.close();
});

test('la file : la limite du jour (CPT-15) fait attendre, sans compter d’échec', async () => {
    const pris = [];
    let reste = 1;
    const w = monter({ modules: ['dl-regles.js', 'dl-file.js'], prepa: (x) => {
        x.API = { mangas: { pages: async () => ({ pages: ['p'] }) } };
        x.Downloads = { download: async (i) => {
            if (!reste) throw Object.assign(new Error('Ta limite…'), { code: 'QUOTA_TELECHARGEMENTS' });
            reste--; pris.push(i.chapterId);
        } };
    } });
    w.DlFile.ajouter([{ chapterId: 'a' }, { chapterId: 'b' }, { chapterId: 'c' }]);
    await souffler();
    assert.deepStrictEqual(pris, ['a']);
    assert.equal(w.DlFile.attente(), 'quota');
    assert.deepStrictEqual(js(w.DlFile.liste().map((i) => [i.chapterId, i.echecs, !!i.bloque])), [['b', 0, false], ['c', 0, false]]);
    reste = 5;
    w.DlFile.reessayer();
    await souffler();
    assert.deepStrictEqual(pris, ['a', 'b', 'c']);
    assert.equal(w.DlFile.attente(), '');
    w.close();
});

test('le passage : les chapitres d’avance d’une série suivie, un numéro une seule fois, et le ménage des lus', async () => {
    const file = [], retires = [];
    const w = monter({ prefs: { dlAutoN: '3', dlApresLecture: '0' }, modules: ['dl-regles.js', 'prechauffe.js'], prepa: (x) => {
        x.API = { isLoggedIn: () => true, me: {
            progress: async () => ({ A: { chapter: 2, source: 's', updatedAt: '2026-01-01' } }), favorites: async () => [{ mangaId: 'A', source: 's', title: 'Série A' }, { mangaId: 'B', source: 's', title: 'Série B' }],
            readChapters: async () => ({ A: [{ chapterId: 'fr1' }, { chapterId: 'fr2' }] }), bookmarks: async () => [{ chapterId: 'fr2' }] },
        mangas: { chaptersFor: async () => ({ results: [6, 5, 4, 3, 2, 1].flatMap((n) => ['en', 'fr'].map((lang) => ({ id: lang + n, chapter: n, lang }))) }) } };
        x.DlFile = { ajouter: (l) => { file.push(...l); return l.length; } };
        x.Downloads = { list: async () => ['fr1', 'fr2', 'en3'].map((id) => ({ chapterId: id, mangaId: 'A', chapterNum: +id.slice(2) })), remove: async (id) => { retires.push(id); } };
    } });
    w.MHDl.basculerSerie('A');
    const r = js(await w.MH.prechauffe.lancer({ force: true }));
    assert.deepStrictEqual(retires, ['fr1'], 'le 2 porte un signet');
    assert.deepStrictEqual(file.map((c) => c.chapterId), ['fr4', 'fr5'], 'le 3 est déjà là, en anglais');
    assert.equal(r.ajoutes, 2);
    w.close();
});
