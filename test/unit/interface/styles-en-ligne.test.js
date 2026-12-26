// UXD-04 — un attribut `style=` ne porte que des données, jamais une apparence.
//
// Une couleur, une marge ou une police écrite dans le HTML échappe aux thèmes,
// au contraste élevé et au mode liseuse : la feuille de style ne peut plus la
// changer. Une page passe donc une VALEUR à sa feuille, par une propriété
// personnalisée (`style="--part:42%"`), et la feuille décide quoi en faire.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const WEB = path.join(__dirname, '..', '..', '..', 'web');
const JS = path.join(WEB, 'assets', 'js');
const lire = (...p) => fs.readFileSync(path.join(...p), 'utf8');

/** Pourquoi ces styles-là restent où ils sont. */
const ADMIS = {
    'chapitre.js': [/^width:\$\{b\.w\}px;height:\$\{b\.h\}px$/, /^\$\{styleBande\(/],   // la place d'une planche, calculée avant son image
    'lecteur-suite.js': [/^width:\$\{b\.w\}px;height:\$\{b\.h\}px$/],                  // la même place, pour le chapitre accroché dessous
    'lecteur-zones.js': [/^\$\{place\(z\)\}$/],                              // le rectangle d'une zone de toucher, réglé par la personne
    'livre-vers-epub.js': [/^text-align:(center|right)$/, /^\$\{esc\(style\)\}$/],   // du contenu de livre, pas de l'interface
};
/** Appelé par aucune page (test/unit/mobile/paquet-sans-orphelins.test.js). */
const ORPHELINS = new Set(['hero3d.js']);

const sansCommentaires = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1').replace(/<!--[\s\S]*?-->/g, '');

function enDur(nom, source) {
    const code = sansCommentaires(source), admis = ADMIS[nom] || [];
    const attributs = [...code.matchAll(/\bstyle=(["'])([\s\S]*?)\1/g)].map((m) => m[2].trim())
        // `--part:…` donne une valeur à la feuille ; `${'--h:' + x}` aussi.
        .filter((v) => v && !/^(\$\{\s*[`'"])?--[\w-]+\s*:/.test(v) || /;\s*(?!--)[a-z-]+\s*:/.test(v))
        .filter((v) => !admis.some((r) => r.test(v)));
    const blocs = [...code.matchAll(/\.style\.cssText\s*=/g)].map(() => 'style.cssText');
    return attributs.concat(blocs);
}

test('aucune page n’écrit son apparence dans un attribut style', () => {
    const trouves = fs.readdirSync(WEB).filter((f) => f.endsWith('.html'))
        .flatMap((f) => enDur(f, lire(WEB, f)).map((v) => `${f} : ${v.slice(0, 90)}`));
    assert.deepEqual(trouves, []);
});

test('aucun script non plus : une classe, ou une valeur passée par « --nom »', () => {
    for (const f of fs.readdirSync(JS).filter((n) => n.endsWith('.js') && !ORPHELINS.has(n))) {
        const v = enDur(f, lire(JS, f));
        assert.equal(v.length, 0, `${f} :\n  ${v.map((x) => x.slice(0, 110)).join('\n  ')}`);
    }
});

test('le contrôle voit bien ce qu’il doit voir', () => {
    assert.equal(enDur('x.js', '<i style="color:red">').length, 1);
    assert.equal(enDur('x.js', '<i style="--part:4%;color:red">').length, 1);
    assert.equal(enDur('x.js', 'el.style.cssText = "a"').length, 1);
    assert.equal(enDur('x.js', '<i style="--part:4%;--h:${teinte}">').length, 0);
    assert.equal(enDur('x.js', "<i style=\"${'--h:' + couleur}\">").length, 0);
});
