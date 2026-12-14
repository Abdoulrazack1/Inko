// ============================================================
// test/unit/lecteur/prechauffe.test.js — les prochains chapitres, sur secteur et Wi-Fi
// ------------------------------------------------------------
// Vérifié sur la vraie page (Chromium, batterie et réseau simulés, deux
// séries en cours : A au chapitre 10, B au 3) :
//   secteur + Wi-Fi     → file : Série A a11, a12 · Série B b4, b5
//   sur batterie        → file vide
//   secteur + mobile    → file vide
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const window = {};
// eslint-disable-next-line no-new-func
new Function('window', 'document', 'navigator', 'localStorage',
    fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'prechauffe.js'), 'utf8'))(window, undefined, {}, {});
const { conditionsReunies, chapitresAPrechauffer } = window.MH.prechauffe;
const versJs = (x) => JSON.parse(JSON.stringify(x));

test('sur secteur, hors réseau mobile, sans économie de données — et rien d\'autre', () => {
    assert.equal(conditionsReunies({ secteur: true, reseau: 'wifi' }), true);
    assert.equal(conditionsReunies({ secteur: true, reseau: 'ethernet' }), true);
    assert.equal(conditionsReunies({ secteur: true, reseau: 'inconnu' }), true, 'un ordinateur de bureau ne dit pas son réseau');
    assert.equal(conditionsReunies({ secteur: false, reseau: 'wifi' }), false);
    assert.equal(conditionsReunies({ secteur: null, reseau: 'wifi' }), false, 'batterie inconnue = non');
    assert.equal(conditionsReunies({ secteur: true, reseau: 'cellular' }), false);
    assert.equal(conditionsReunies({ secteur: true, reseau: 'wifi', economie: true }), false);
});

test('les deux chapitres qui suivent la position, dans l\'ordre, sans ce qui est déjà là', () => {
    const chaps = ['12', '9', '11', '10', '13', 'extra'].map(n => ({ id: `c${n}`, chapter: n }));
    assert.deepStrictEqual(versJs(chapitresAPrechauffer(chaps, 10, new Set())).map(c => c.id), ['c11', 'c12']);
    assert.deepStrictEqual(versJs(chapitresAPrechauffer(chaps, 10, new Set(['c11']))).map(c => c.id), ['c12'], 'la fenêtre ne grossit pas à chaque passage');
    assert.deepStrictEqual(versJs(chapitresAPrechauffer(chaps, 13, new Set())), [], 'à jour : rien à préparer');
});

test('au plus une fois toutes les six heures, et désactivé par défaut', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'prechauffe.js'), 'utf8');
    assert.match(src, /const INTERVALLE = 6 \* 3600 \* 1000;/);
    assert.match(src, /getPref\?\.\('prechauffe'\) === '1'/);
});

// ── FEA-13 : combien par série, et la fenêtre qui glisse ──────
function charger(prefs = {}, { metas = [], progression = {} } = {}) {
    const retires = [];
    const ls = new Map();
    const w = {
        Storage: { getPref: (k) => prefs[k] },
        API: { isLoggedIn: () => true, me: { progress: async () => progression, favorites: async () => [] }, mangas: { chaptersFor: async () => ({ results: [] }) } },
        DlFile: { ajouter: () => 0 },
        Downloads: { list: async () => metas, remove: async (id) => { retires.push(id); } },
    };
    new Function('window', 'document', 'navigator', 'localStorage',
        fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'prechauffe.js'), 'utf8'))(
        w, undefined, {}, { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)) });
    return { P: w.MH.prechauffe, retires };
}

test('chapitres par série : 2 par défaut, 5 ou 10 au choix, rien d’autre', () => {
    assert.equal(charger({}).P.parSerie(), 2);
    assert.equal(charger({ prechauffeN: '5' }).P.parSerie(), 5);
    assert.equal(charger({ prechauffeN: '10' }).P.parSerie(), 10);
    assert.equal(charger({ prechauffeN: '400' }).P.parSerie(), 2);
});

test('ne sont retirés que les chapitres préparés d’avance et dépassés', () => {
    const { P } = charger();
    const metas = [
        { chapterId: 'a9', mangaId: 'A', chapterNum: 9, auto: true },
        { chapterId: 'a10', mangaId: 'A', chapterNum: 10, auto: true },     // la position : on le lit
        { chapterId: 'a8', mangaId: 'A', chapterNum: 8 },                   // à la main : jamais
        { chapterId: 'b1', mangaId: 'B', chapterNum: 1, auto: true },       // pas de position connue
    ];
    assert.deepStrictEqual(versJs(P.depasses(metas, { A: 10 })).map(m => m.chapterId), ['a9']);
});

test('le ménage passe même sur batterie, et la file reçoit la marque « auto »', async () => {
    const metas = [{ chapterId: 'a9', mangaId: 'A', chapterNum: 9, auto: true }];
    const { P, retires } = charger({ prechauffe: '1' }, { metas, progression: { A: { chapter: 10, source: 's' } } });
    const r = await P.lancer({ force: true });
    assert.deepStrictEqual(retires, ['a9']);
    assert.equal(r.raison, 'conditions', 'pas de batterie connue : rien n’est mis en file');
    const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'prechauffe.js'), 'utf8');
    assert.match(src, /ajouter\(lot\.map\(c => \(\{ auto: true,/);
    const file = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'dl-file.js'), 'utf8');
    assert.equal((file.match(/auto \? \{ auto: true \} : \{\}/g) || []).length, 2, 'la marque traverse la file jusqu’au téléchargement');
});
