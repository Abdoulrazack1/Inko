// PER-03 — les causes de décalage de mise en page trouvées à la mesure ne
// reviennent pas. Chacune a été relevée au navigateur (PerformanceObserver
// « layout-shift », bureau 1920 px et téléphone 390 px) ; ce test garde les
// correctifs en place, la sonde `pages` mesure le résultat.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const lire = (...p) => fs.readFileSync(path.join(__dirname, '..', '..', '..', ...p), 'utf8');
const GLOBAL = lire('web', 'assets', 'css', 'global.css');
const CAT_CSS = lire('web', 'assets', 'css', 'catalogue.css');
const CAT_HTML = lire('web', 'catalogue.html');

test('la zone de clic étendue ne force plus « position: relative » sur les contrôles positionnés', () => {
    // Spécificité (0,1,1) : elle battait `.skip-link { position: fixed }` —
    // le lien d'évitement entrait dans le flux et décalait <main> de 23 px.
    assert.ok(!/^\s*button, a\[href\], \[role='button'\], input\[type='checkbox'\], input\[type='radio'\], summary \{\s*position: relative;/m.test(GLOBAL),
        'le sélecteur nu (0,1,1) est revenu');
    const n = (GLOBAL.match(/:where\(button, a\[href\], \[role='button'\], input\[type='checkbox'\], input\[type='radio'\], summary\) \{\s*position: relative;/g) || []).length;
    assert.strictEqual(n, 2, 'souris et doigt');
    assert.match(GLOBAL, /\.skip-link \{\s*position: fixed;/);
});

test('le pied de page reste sous la ligne de flottaison pendant le chargement', () => {
    const i = GLOBAL.indexOf('#main:has(~ #footer-slot) { min-height: 100vh; }');
    assert.notEqual(i, -1);
    // Tout ce qui suit le marqueur du repli aspect-ratio est RÉÉCRIT par
    // gen-repli-aspect-ratio.js : une règle posée après disparaîtrait.
    const repli = GLOBAL.indexOf('/* ══ REPLI aspect-ratio');
    assert.ok(repli === -1 || i < repli, 'la règle doit précéder le bloc généré');
});

test('catalogue : barre des sources et bouton « Filtres » présents dès le premier rendu', () => {
    const barre = CAT_HTML.indexOf('<div id="sourceBar" class="cat-sourcebar"></div>');
    const recherche = CAT_HTML.indexOf('<div class="cat-search">');
    assert.ok(barre !== -1 && barre < recherche, 'la barre précède la recherche, comme quand le script l’insérait');
    assert.match(CAT_CSS, /\.cat-sourcebar \{[^}]*min-height: var\(--sp-5\)/);
    assert.match(CAT_CSS, /\n\.cat-sourcebar \{\s*display: flex; flex-wrap: nowrap; overflow-x: auto;/,
        'une seule rangée à toute largeur : à la ligne ou non selon la police, la page sautait');

    assert.match(CAT_HTML, /<button type="button" id="btnFiltresFeuille" class="[^"]*cat-btn-filtres">Filtres<\/button>/);
    // Même frontière que `initFeuilleFiltres` (matchMedia 900 px).
    assert.match(lire('web', 'assets', 'js', 'catalogue.js'), /matchMedia\('\(max-width: 900px\)'\)/);
    assert.match(CAT_CSS, /@media \(max-width: 900px\) \{\s*\.cat-btn-filtres \{ display: inline-flex; \}/);
    assert.match(CAT_CSS, /@media \(max-width: 900px\) \{\s*\.catalogue-layout > \.filters-sidebar \{ display: none; \}/,
        'masquée à sa place d’origine seulement : déplacée dans la feuille, elle doit s’afficher');
    assert.match(CAT_CSS, /\.results-count \{ min-height: 1\.5em; \}/);
});
