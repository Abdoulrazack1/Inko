// UXD-01 — un texte se lit dans tous les thèmes.
//
// Mesuré le 23 décembre 2026 : les écarts des statistiques étaient à 1,03 de
// contraste en thème clair (encre fixe sur fond d'encre), et douze textes en
// rouge, vert ou ambre passaient sous 4,5. Les teintes de texte existent
// (`--red-text`…) : les teintes nues restent aux icônes et aux aplats.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..', '..', 'web', 'assets');
const feuilles = [];
for (const d of ['css', 'js']) for (const f of fs.readdirSync(path.join(RACINE, d))) if (f.endsWith('.' + d)) feuilles.push([f, fs.readFileSync(path.join(RACINE, d, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]);

// Des icônes seules : 3 pour 1 suffit (WCAG 1.4.11).
const ICONES = ['.card-fav-btn.is-fav', '.lib2-del:hover'];

test('un texte en couleur prend la teinte prévue pour le texte', () => {
    const fautes = [];
    for (const [f, t] of feuilles) for (const m of t.matchAll(/([^{};]*)\{[^{}]*[;{\s]color:\s*var\(--(red|green|blue|amber)\)/g)) {
        const sel = m[1].trim();
        if (!ICONES.includes(sel)) fautes.push(`${f} ${sel} : var(--${m[2]}) → var(--${m[2]}-text)`);
    }
    assert.deepEqual(fautes, []);
});

test('sur un fond d’encre, le texte prend la couleur du fond de page', () => {
    // `--affiche-encre` est une encre fixe : en clair, `--text` l'est presque autant.
    const fautes = [];
    for (const [f, t] of feuilles) for (const m of t.matchAll(/([^{};]*)\{([^{}]*)\}/g)) {
        if (/background(-color)?:\s*var\(--text\)/.test(m[2]) && /[;{\s]color:\s*var\(--affiche-encre\)/.test(m[2])) fautes.push(`${f} ${m[1].trim()}`);
    }
    assert.deepEqual(fautes, []);
});

test('un bouton invisible ne prend pas le focus', () => {
    const blocs = feuilles.find(([f]) => f === 'blocs.css')[1];
    assert.match(/#btnBackTop \{([^}]*)\}/.exec(blocs)[1], /visibility: hidden/);
    assert.match(/#btnBackTop\.vu \{([^}]*)\}/.exec(blocs)[1], /visibility: visible/);
});
