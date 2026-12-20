// SOC-04 : recommander une série au foyer — branchements côté page.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const RACINE = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8');

test('la fiche propose « Recommander » une fois connecté, et charge le module avant elle', () => {
    const serie = lire('web', 'assets', 'js', 'serie.js');
    assert.match(serie, /window\.MHRecommander && API\.isLoggedIn\(\)/);
    assert.match(serie, /MHRecommander\.ouvrir\(/);
    const html = lire('web', 'serie.html');
    assert.ok(html.indexOf('serie-recommander.js') > 0 && html.indexOf('serie-recommander.js') < html.indexOf('assets/js/serie.js'));
});

test('le mot est borné comme sur le serveur, et le texte de la feuille est échappé', () => {
    const src = lire('web', 'assets', 'js', 'serie-recommander.js');
    const serveur = require(path.join(RACINE, 'server', 'lib', 'recommandations.js'));
    assert.match(src, new RegExp(`MOT_MAX = ${serveur.MOT_MAX}\\b`));
    assert.match(lire('server', 'routes', 'index.js'), new RegExp(`mot: T\\.texte\\(${serveur.MOT_MAX}\\)`));
    assert.doesNotMatch(src, /innerHTML = `/);
});

test('la cloche a une icône pour les recommandations', () => {
    assert.match(lire('web', 'assets', 'js', 'cloche.js'), /recommandation: 'heart'/);
});
