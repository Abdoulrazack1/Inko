// SOC-04 : recommander une série au foyer — branchements côté page.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const RACINE = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8');

test('la fiche propose « Recommander » une fois connecté, et amène le module au clic', () => {
    const serie = require('../../helpers/source-lecteur').sourcePage('serie.js');
    assert.match(serie, /API\.isLoggedIn\(\) \? `<button class="serie-pop-item" id="btnRecommander"/);
    assert.match(serie, /charger\('assets\/js\/serie-recommander\.js'\);[^\n]*\n\s*window\.MHRecommander\.ouvrir\(/);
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
