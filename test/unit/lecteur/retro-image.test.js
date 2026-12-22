// ============================================================
// test/unit/lecteur/retro-image.test.js — FEA-23 : la rétrospective en image
// ------------------------------------------------------------
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const racine = path.join(__dirname, '..', '..', '..');
const SRC = fs.readFileSync(path.join(racine, 'web', 'assets', 'js', 'retro-image.js'), 'utf8');
function charger() {
    const window = {};
    new Function('window', SRC)(window);
    return window.MH.retroImage;
}

test('heures : seulement celles de l’année, mesurées', () => {
    const { secondesAnnee } = charger();
    const parJour = [
        { jour: '2025-12-31', secondes: 9000 },
        { jour: '2026-01-02', secondes: 1800 },
        { jour: '2026-03-10', secondes: 3600 },
    ];
    assert.strictEqual(secondesAnnee(parJour, 2026), 5400);
    assert.strictEqual(secondesAnnee(null, 2026), 0);
});

test('durée lisible : minutes, heures avec une décimale, puis heures rondes', () => {
    const { libelleDuree } = charger();
    assert.strictEqual(libelleDuree(20), '1 min');
    assert.strictEqual(libelleDuree(42 * 60), '42 min');
    assert.strictEqual(libelleDuree(7.5 * 3600), '7,5 h');
    assert.strictEqual(libelleDuree(3 * 3600), '3 h', 'pas de « 3,0 h »');
    assert.strictEqual(libelleDuree(126.4 * 3600), '126 h');
});

test('carte d’activité : 53 semaines × 7 jours, lundi en haut, niveaux relatifs au meilleur jour', () => {
    const { grilleAnnee } = charger();
    // 1er janvier 2026 = jeudi : les trois premières cases (lun, mar, mer) sont hors de l'année.
    const g = grilleAnnee({ '2026-01-01': 2, '2026-01-05': 8, '2025-12-31': 50 }, 2026);
    assert.strictEqual(g.length, 53);
    assert.ok(g.every(c => c.length === 7));
    assert.deepStrictEqual(g[0].slice(0, 4), [null, null, null, 1], 'jeudi 1er : 2/8 → niveau 1');
    assert.strictEqual(g[1][0], 4, 'lundi 5 janvier, le meilleur jour');
    const cases = g.flat().filter(x => x !== null);
    assert.strictEqual(cases.length, 365, 'chaque jour de l’année, une fois');
    assert.ok(grilleAnnee({}, 2026).flat().every(x => x === null || x === 0), 'une année vide reste vide');
});

test('branchements : bouton, heures mesurées, script chargé', () => {
    const stats = fs.readFileSync(path.join(racine, 'web', 'assets', 'js', 'stats.js'), 'utf8');
    assert.match(stats, /id="retroImage"/);
    assert.match(stats, /addEventListener\('click', enregistrerRetroImage\)/);
    assert.match(stats, /API\.me\.tempsLecture\(365\)/);
    assert.match(stats, /if \(!r\?\.mesure \|\| !sec\) return;/, 'jamais une estimation dans un bilan partagé');
    const html = fs.readFileSync(path.join(racine, 'web', 'stats.html'), 'utf8');
    assert.ok(html.indexOf('retro-image.js') > 0 && html.indexOf('retro-image.js') < html.indexOf('assets/js/stats.js'));
});
