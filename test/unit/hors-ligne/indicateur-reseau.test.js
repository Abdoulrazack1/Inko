// FEA-15 : le lecteur dit quand la liaison ralentit la lecture, et se tait sinon.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const C = ['lecteur-prechargement.js', 'chapitre.js']
    .map((f) => fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', f), 'utf8').replace(/\r\n/g, '\n')).join('\n');

function decrire() {
    const debut = C.indexOf('    function decrireReseau(');
    const fin = C.indexOf('    if (window.MH) window.MH._decrireReseau = decrireReseau;');
    assert.ok(debut > 0 && fin > debut, 'la fonction doit rester repérable');
    return new Function(C.slice(debut, fin) + '\nreturn decrireReseau;')();
}

test('hors ligne et liaison lente sont dits ; une bonne liaison ne montre rien', () => {
    const d = decrire();
    assert.strictEqual(d(false, 6).court, 'Hors ligne');
    assert.strictEqual(d(true, 1).court, 'Liaison lente');
    assert.match(d(true, 1).long, /une seule planche est préparée d’avance/);
    assert.strictEqual(d(true, 3), null);
    assert.strictEqual(d(true, 6), null);
});

test('l’indicateur suit chaque page, et les changements de connexion', () => {
    assert.match(C, /preloadNextChapter\(\{ profond: true \}\);\n        afficherReseau\(fenetre\);/);
    assert.match(C, /window\.addEventListener\('offline', \(\) => afficherReseau\(\)\);/);
    assert.match(C, /<span class="modebar-reseau" role="status" hidden><\/span>/);
});

test('une planche sortie du cache ne compte pas comme mesure de la liaison', () => {
    const debut = C.indexOf('    let dureesPages = [];');
    const fin = C.indexOf('    // FEA-15 : la fenêtre s');
    assert.ok(debut > 0 && fin > debut);
    const f = new Function('navigator', C.slice(debut, fin) + '\nreturn { noterDureePage, fenetrePrechargement };');
    const lent = f({});
    [2846, 10, 10, 10, 2851, 10, 2852].forEach(ms => lent.noterDureePage(ms));
    assert.strictEqual(lent.fenetrePrechargement(), 1, 'trois planches à 2,8 s : liaison lente, malgré les relectures du cache');
    const rapide = f({});
    [120, 180, 150].forEach(ms => rapide.noterDureePage(ms));
    assert.strictEqual(rapide.fenetrePrechargement(), 6);
});

test('une planche déjà demandée n’est pas redemandée ; un échec pourra l’être', () => {
    assert.match(C, /if \(pagesDemandees\.has\(src\)\) return;\n        pagesDemandees\.add\(src\);/);
    assert.match(C, /im\.onerror = \(\) => pagesDemandees\.delete\(src\);/);
});
