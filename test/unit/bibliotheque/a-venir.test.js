// ============================================================
// test/unit/bibliotheque/a-venir.test.js — FEA-18 : la prochaine sortie, estimée
// ------------------------------------------------------------
// Dernière sortie + écart médian mesuré (migration 27) = la prochaine. Seuls
// les rythmes réguliers sont datés ; une sortie en retard d'un écart entier
// est une pause, pas un retard.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'bibliotheque-sorties.js'), 'utf8');
const i = SRC.indexOf('    const TRANCHES_AVENIR = [');
const j = SRC.indexOf('    function renderAVenir(');
assert.ok(i > 0 && j > i, 'le bloc « à venir » doit rester repérable');
const grouper = new Function(SRC.slice(i, j) + 'return grouperAVenir;')();
const MAINTENANT = new Date(2026, 11, 5, 15, 0);            // samedi 5 décembre, 15 h
const il_y_a = (jours) => new Date(MAINTENANT.getTime() - jours * 86400000).toISOString();
const serie = (mangaId, rythme, rythmeJours, joursDepuis, extra = {}) =>
    ({ mangaId, rythme, rythmeJours, latestAt: il_y_a(joursDepuis), ...extra });

test('chaque série régulière tombe dans sa tranche, la plus proche d’abord', () => {
    const g = grouper([
        serie('mois', 'mensuel', 30, 20),        // attendue dans 10 j
        serie('demain', 'hebdo', 7, 6),          // dans 1 j
        serie('auj', 'hebdo', 7, 7),             // aujourd'hui
        serie('retard', 'hebdo', 7, 9),          // attendue il y a 2 j
        serie('sem', 'hebdo', 7, 3),             // dans 4 j
        serie('bi', 'hebdo', 3, 1),              // tous les 3 j : dans 2 j
    ], MAINTENANT);
    assert.deepStrictEqual(g.map(x => [x.libelle, x.items.map(f => f.mangaId)]), [
        ['En retard', ['retard']],
        ['Aujourd’hui', ['auj']],
        ['Demain', ['demain']],
        ['Cette semaine', ['bi', 'sem']],
        ['Dans deux semaines', ['mois']],
    ]);
    assert.strictEqual(g[0].items[0].dans, -2);
});

test('pas de date inventée : irrégulier, à l’arrêt, sans rythme, terminée ou abandonnée', () => {
    const g = grouper([
        serie('irr', 'irregulier', 9, 3),
        serie('arret', 'arret', null, 200),
        serie('rien', null, null, 3),
        serie('fini', 'hebdo', 7, 3, { status: 'completed' }),
        serie('lache', 'hebdo', 7, 3, { status: 'dropped' }),
        { mangaId: 'sansdate', rythme: 'hebdo', rythmeJours: 7, latestAt: null },
    ], MAINTENANT);
    assert.deepStrictEqual(g, []);
});

test('un écart entier de retard : c’est une pause, elle sort de la liste ; au-delà de 14 jours : trop loin', () => {
    const g = grouper([
        serie('pause', 'hebdo', 7, 15),           // attendue il y a 8 j > 7 j d'écart
        serie('loin', 'mensuel', 40, 2),          // dans 38 j
        serie('juste', 'hebdo', 7, 14),           // attendue il y a 7 j : encore « en retard »
    ], MAINTENANT);
    assert.deepStrictEqual(g.map(x => [x.libelle, x.items.map(f => f.mangaId)]), [['En retard', ['juste']]]);
});

test('la page a sa section, rendue avec l’onglet Mises à jour', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'bibliotheque.html'), 'utf8');
    assert.match(html, /<section id="updAVenir"[^>]*hidden>/);
    // Le titre n'existe qu'une fois la section remplie : elle s'y relie à ce moment-là.
    assert.ok(SRC.includes("el.setAttribute('aria-labelledby', 'updAVenirTitre')"));
    const PAGE = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'bibliotheque.js'), 'utf8');
    assert.ok(PAGE.split('rendreSorties();').length - 1 >= 2, 'rendue à l’ouverture de l’onglet et après une vérification');
});
