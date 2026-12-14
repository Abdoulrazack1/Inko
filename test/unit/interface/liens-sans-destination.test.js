// UX-06 (suite de la sonde `boutons`) — aucun lien sans destination.
//   · « Raccourcis clavier » visait #raccourcis, une ancre présente sur
//     aucune page : il ouvre une fenêtre, c'est un bouton ;
//   · les onglets du profil portaient href="#" : ils visent leur panneau ;
//   · « Voir toute la collection » activait un onglet `library` inexistant
//     (le profil se vidait) : il mène à la bibliothèque.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const lire = (...p) => fs.readFileSync(path.join(__dirname, '..', '..', '..', ...p), 'utf8');

test('le pied de page n’a plus de lien vers une ancre inexistante', () => {
    const g = lire('web', 'assets', 'js', 'global.js');
    assert.ok(!g.includes('href="#raccourcis"'));
    assert.match(g, /<button type="button" class="footer-lien" data-aide-raccourcis>Raccourcis clavier \(\?\)<\/button>/);
    assert.match(lire('web', 'assets', 'css', 'global.css'), /\.footer-col \.footer-lien \{ background: none; border: 0;/);
});

test('profil : chaque lien a une destination réelle', () => {
    const html = lire('web', 'profil.html');
    for (const m of html.matchAll(/<a href="#([^"]*)" class="(?:sidebar-nav-item|card-link)"/g)) {
        assert.ok(m[1], 'href="#" vide');
        assert.ok(html.includes(`id="${m[1]}"`), `l’ancre #${m[1]} doit exister`);
    }
    assert.match(html, /<a href="bibliotheque\.html" class="card-link" data-goto="library">/);
    const js = lire('web', 'assets', 'js', 'profil.js');
    assert.match(js, /if \(el && existe\(el\.dataset\.goto\)\)/, 'un onglet inexistant laisse le vrai lien s’appliquer');
    assert.match(js, /addEventListener\('hashchange'/);
});
