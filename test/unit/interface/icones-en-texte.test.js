// UXD-05 — une icône est un dessin, pas une lettre.
//
// Un « ✕ », un « ⋯ » ou un « ★ » change de forme, de poids et de hauteur d'une
// police à l'autre ; certains deviennent des emojis en couleur sur Android. Un
// lecteur d'écran les lit à voix haute. MH.icon() donne le même trait partout.
//
// Restent du texte : une touche du clavier (<kbd>←</kbd>), une flèche entre deux
// valeurs (« v1 → v2 »), une multiplication (« 1,5× »), un chemin de menus
// (« Paramètres › Appareils »).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadGlobal } = require('../../helpers/dom.js');

const WEB = path.join(__dirname, '..', '..', '..', 'web');
const GLYPHES = '⋯⋮✕✖✗×→←↑↓↕↻⟳↩✓✔●★☆⚑⚠⏸⏵▶▸▾▲▼‹＋−';

/** Pourquoi ces lignes-là gardent leur signe. */
const ADMIS = {
    'lecteur-panneau.js': /rs-touches/,                 // la liste des touches du clavier
    'import-lot.js': /`→ \$\{l\.nom\}`/,                 // « → nouveau nom » : le fichier après renommage
    'remplacements-texte.js': /(→|=>)/,                 // la syntaxe « Ancien → Nouveau » que la personne tape
    'stats-periode.js': /'−'/,                          // un écart négatif
    'recherche.js': /'− '/, 'catalogue.js': /− ` : ''/, // un genre écarté, à côté de « + »
};
const sansCommentaires = (s) => s.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' ')).replace(/(^|\s)\/\/.*$/gm, '$1');

function enTexte(nom, source) {
    const G = `[${GLYPHES}]`, fautes = [];
    // Seul dans un élément ou une chaîne, ou collé au début ou à la fin d'un libellé.
    const motif = new RegExp(`[>'"\`]\\s*${G}+\\s*[<'"\`]|[>'"\`]\\s*${G}+\\s+[^\\s'"\`<]|[^\\s'"\`>(]\\s+${G}+\\s*[<'"\`]`, 'g');
    sansCommentaires(source).split('\n').forEach((l, i) => {
        if (ADMIS[nom]?.test(l)) return;
        const code = l.replace(/<kbd\b[^>]*>.*?<\/kbd>/g, '').replace(/\btitle="[^"]*"/g, '')
            .replace(/'\s?[×°%]'/g, '')             // l'unité d'un nombre
            .replace(/(<\/\w+>|\}) → (<\w+>)/g, '$1$2');   // une flèche entre deux valeurs
        for (const m of code.matchAll(motif)) fautes.push(`${nom}:${i + 1} ${m[0].trim()}`);
    });
    return fautes;
}

test('aucune page ni aucun script n’écrit une icône avec une lettre', () => {
    const js = path.join(WEB, 'assets', 'js');
    const fautes = [
        ...fs.readdirSync(WEB).filter((f) => f.endsWith('.html')).flatMap((f) => enTexte(f, fs.readFileSync(path.join(WEB, f), 'utf8'))),
        ...fs.readdirSync(js).filter((f) => f.endsWith('.js') && !['three.min.js', 'hero3d.js'].includes(f)).flatMap((f) => enTexte(f, fs.readFileSync(path.join(js, f), 'utf8'))),
    ];
    assert.deepEqual(fautes, []);
});

test('aucune feuille non plus : un masque prend la couleur du texte', () => {
    const css = path.join(WEB, 'assets', 'css');
    const fautes = fs.readdirSync(css).filter((f) => f.endsWith('.css')).flatMap((f) =>
        [...sansCommentaires(fs.readFileSync(path.join(css, f), 'utf8')).matchAll(new RegExp(`content:\\s*["'][^"']*[${GLYPHES}][^"']*["']`, 'g'))].map((m) => `${f} : ${m[0]}`));
    assert.deepEqual(fautes, []);
});

test('le contrôle voit bien ce qu’il doit voir', () => {
    for (const s of ['<button>✕</button>', "b.textContent = '‹';", '<a>Voir tous →</a>', "'↻ Reprendre'", "'Tout est lu ✓'"]) assert.equal(enTexte('x.js', s).length, 1, s);
    for (const s of ['<kbd>←</kbd> pages', '`v${a} → <b>v${b}</b>`', "v.toFixed(1) + '×'", '`${l}×${h}`', 'Paramètres › Appareils', '// un ✓ en commentaire']) assert.deepEqual(enTexte('x.js', s), [], s);
});

test('les étoiles d’une note : une seule boîte, remplie à la bonne largeur', () => {
    const { window } = loadGlobal();
    // La page Profil est la seule à les dessiner (C22).
    window.eval(/window\.MH\.stars = function[\s\S]*?\n    \};/.exec(require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'profil.js'), 'utf8'))[0]);
    const boite = window.document.createElement('div');
    for (const [note, part] of [[4.5, '90%'], [0, '0%'], [null, '0%'], [7, '100%']]) {
        boite.innerHTML = window.MH.stars(note);
        const s = boite.firstElementChild;
        assert.equal(s.style.getPropertyValue('--part'), part);
        assert.equal(s.getAttribute('aria-hidden'), 'true', 'le chiffre est écrit à côté');
        assert.equal(boite.textContent, '');
    }
});

test('une icône posée dans MH.html n’y est pas échappée : on lirait « <svg… » à sa place', () => {
    const js = path.join(WEB, 'assets', 'js');
    const fautes = [];
    for (const f of fs.readdirSync(js).filter((x) => x.endsWith('.js'))) {
        const source = fs.readFileSync(path.join(js, f), 'utf8');
        // Ce que contient le gabarit lui-même : un autre gabarit niché s'ouvre sur « ` ».
        for (const m of source.matchAll(/MH\.html`[^`]*/g)) {
            for (const i of m[0].matchAll(/\$\{\s*(?:MH\.icon|MH\.stars|MH\.heartIcon)\(/g)) {
                fautes.push(`${f}:${source.slice(0, m.index + i.index).split('\n').length}`);
            }
        }
    }
    assert.deepEqual(fautes, []);
});
