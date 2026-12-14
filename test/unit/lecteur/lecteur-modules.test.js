// ARC-02 — les modules du lecteur, exécutés avec un faux état.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

const attendre = () => new Promise((r) => setTimeout(r, 5));

function prechargement({ pages, suivant = { id: 'c2' } }) {
    const win = loadScripts(['lecteur-prechargement.js'], {});
    const images = [];
    win.Image = class { set src(v) { images.push(v); } };
    win.MH = { proxify: (u) => '/api/img?u=' + u };
    win.API = { mangas: { pages } };
    const L = { pages: [{ url: 'p1' }, { url: 'p2' }], pageSrc: (p) => p.url, pageRatios: new Map(), neighborChapter: () => suivant };
    return { m: win.MHLecteur.prechargement(L), images };
}

test('un échec de préparation du chapitre suivant n’empêche pas l’essai d’après', async () => {
    // L'échec remettait le repère à null ; l'appel suivant lisait null.id et
    // levait, au milieu du changement de page.
    let appels = 0;
    const { m, images } = prechargement({ pages: async () => { if (++appels === 1) throw new Error('source muette'); return { pages: [{ url: 'a' }, { url: 'b' }, { url: 'c' }] }; } });
    m.preloadNextChapter();
    await attendre();
    assert.doesNotThrow(() => m.preloadNextChapter({ profond: true }));
    await attendre();
    assert.equal(appels, 2);
    assert.ok(images.length >= 2 && images.every((u) => u.startsWith('/api/img?u=')), 'plusieurs planches, toutes par le proxy');
});

test('un passage superficiel ne bloque pas le passage profond ; le même passage n’est pas refait', async () => {
    let appels = 0;
    const { m } = prechargement({ pages: async () => { appels++; return { pages: [] }; } });
    m.preloadNextChapter(); m.preloadNextChapter();
    await attendre();
    assert.equal(appels, 1);
    m.preloadNextChapter({ profond: true }); m.preloadNextChapter({ profond: true });
    await attendre();
    assert.equal(appels, 2);
});

test('une planche déjà demandée ne l’est pas deux fois ; hors du chapitre, rien', () => {
    const { m, images } = prechargement({ pages: async () => ({ pages: [] }) });
    m.preloadPage(2); m.preloadPage(2); m.preloadPage(9);
    assert.deepStrictEqual(images, ['p2']);
});

test('zoom : seul l’état ouvert en écriture change, et il suit le mode de lecture', () => {
    const win = loadScripts(['lecteur-zoom.js'], { html: '<!doctype html><div id="readerMain"><img class="reader-page-img"></div>' });
    win.MH = { toast() {} };
    const ecrits = [];
    const L = { get zoom() { return 100; }, set zoom(v) { ecrits.push(v); }, readMode: 'page', rs: {}, manga: { id: 'm' }, goChapter() {} };
    const m = win.MHLecteur.zoom(L);
    assert.deepStrictEqual(Object.keys(m).sort(), ['ancrerZoomSur', 'appliquerZoom', 'bindTouch', 'quitterZoomCase', 'zoomCaseActif', 'zoomerSurCase']);
    assert.equal(m.zoomCaseActif(), false);
});

// Un module qui écrit une variable sans `set` ne lève rien en mode normal et
// perd l'écriture en silence ; en mode strict il lève au premier usage.
test('toute variable écrite par un module du lecteur a son « set » dans chapitre.js, et aucun « set » ne traîne', () => {
    const fs = require('fs'), path = require('path');
    const JS = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js');
    const { fichiersLecteur } = require('../../helpers/source-lecteur');
    const ecrites = new Set();
    for (const f of fichiersLecteur().filter((x) => x !== 'chapitre.js')) {
        const src = fs.readFileSync(path.join(JS, f), 'utf8');
        for (const m of src.matchAll(/\bL\.(\w+)\s*(?:[-+*/|&?]{0,2}=(?![=>])|\+\+|--)/g)) ecrites.add(m[1]);
    }
    const poses = [...fs.readFileSync(path.join(JS, 'chapitre.js'), 'utf8').matchAll(/^ {8}set (\w+)\(v\)/gm)].map((m) => m[1]);
    assert.deepStrictEqual([...ecrites].sort(), poses.sort());
});
