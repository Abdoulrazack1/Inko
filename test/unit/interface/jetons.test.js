// UXD-02 : une seule source pour les jetons de style, et tout le reste s'en déduit.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const G = require('../../../scripts/build/gen-jetons');

const RACINE = path.join(__dirname, '..', '..', '..');
const lire = (f) => fs.readFileSync(path.join(RACINE, f), 'utf8');
const SOURCE = path.join('design', 'jetons.json');
const doc = () => JSON.parse(lire(SOURCE));
/** Génère comme si `quoi` avait un autre contenu. */
const avec = (quoi) => G.generer((f) => quoi[f.split(path.sep).join('/')] ?? lire(f));
const base = (d) => d.sets.base.sources[0];

test('la feuille, Android, theme.js et Figma ont les valeurs de la source', () => {
    const devies = [...G.generer()].filter(([f, contenu]) => lire(f) !== contenu).map(([f]) => f);
    assert.deepEqual(devies, [], 'Relance : node scripts/build/gen-jetons.js');
});

test('une couleur changée une fois change partout', () => {
    const d = doc();
    base(d).marque.kakishibu.$value.hex = '#123456';
    base(d).surface.cadre.$value.hex = '#abcdef';
    const s = Object.fromEntries([...avec({ 'design/jetons.json': JSON.stringify(d) })].map(([f, c]) => [f.split(path.sep).join('/'), c]));
    assert.match(s['web/assets/css/global.css'], /--kakishibu:\s+#123456;/);
    assert.match(s['android/app/src/main/res/values/colors.xml'], /colorPrimary">#123456</);
    assert.match(s['web/assets/js/theme.js'], /CADRES = \{ light: '#abcdef'/);
    const figma = JSON.parse(s['design/figma/inko-clair.tokens.json']);
    assert.equal(figma.marque.kakishibu.$value.hex, '#123456');
    assert.deepEqual(figma.accent.accent.$value.components, [0.0706, 0.2039, 0.3373], 'l’alias suit');
    // Le contraste a la sienne : elle ne bouge pas.
    assert.equal(JSON.parse(s['design/figma/inko-contraste.tokens.json']).marque.kakishibu.$value.hex, '#8a3a11');
    // Les commentaires de la feuille disent pourquoi : aucun ne part.
    const commentaires = (t) => (t.match(/\/\*[\s\S]*?\*\//g) || []).length;
    assert.equal(commentaires(s['web/assets/css/global.css']), commentaires(lire('web/assets/css/global.css')));
});

test('un jeton nouveau entre dans son bloc ; un jeton écrit à la main est refusé', () => {
    const d = doc();
    d.modifiers.edition.contexts.contraste[0].taille['t-essai'] = { $value: { value: 1.5, unit: 'rem' } };
    const css = avec({ 'design/jetons.json': JSON.stringify(d) }).get(path.join('web', 'assets', 'css', 'global.css'));
    const i = css.indexOf('html[data-theme="contrast"] {');
    assert.ok(css.slice(i, css.indexOf('\n}', i)).includes('--t-essai: 1.5rem;'));
    const intrus = lire('web/assets/css/global.css').replace(':root {', ':root {\n  --intrus: 3px;');
    assert.throws(() => avec({ 'web/assets/css/global.css': intrus }), /--intrus est écrit/);
});

test('un alias vers rien, ou en boucle, se voit', () => {
    const d = doc();
    base(d).accent.accent.$value = '{marque.absent}';
    assert.throws(() => avec({ 'design/jetons.json': JSON.stringify(d) }), /« absent » n'existe pas/);
    base(d).accent.accent.$value = '{accent.orange}';
    assert.throws(() => avec({ 'design/jetons.json': JSON.stringify(d) }), /en boucle/);
});

test('la source suit le format du W3C', () => {
    const d = doc(), noms = [];
    const suivre = (g, type, chemin) => {
        for (const [k, o] of Object.entries(g)) {
            if (k.startsWith('$')) { assert.ok(['$type', '$description', '$extensions'].includes(k), `${chemin}.${k}`); continue; }
            assert.doesNotMatch(k, /[{}.]/, k);
            if (!('$value' in o)) { suivre(o, o.$type || type, `${chemin}.${k}`); continue; }
            noms.push(k);
            const t = o.$type || type;
            assert.ok(['color', 'dimension', 'fontFamily', 'cubicBezier', 'transition', 'shadow', 'duration', 'number'].includes(t), `${chemin}.${k} : ${t}`);
            if (typeof o.$value === 'string') assert.match(o.$value, /^\{[\w-]+\.[\w-]+\}$/);
            else if (t === 'color') assert.ok(o.$value.colorSpace === 'srgb' && o.$value.components.length === 3 && /^#[0-9a-f]{6}$/.test(o.$value.hex), k);
            else if (t === 'dimension') assert.ok(['px', 'rem'].includes(o.$value.unit), k);
        }
    };
    Object.values(d.sets).forEach((e) => e.sources.forEach((s) => suivre(s, undefined, '')));
    Object.values(d.modifiers.edition.contexts).flat().filter((s) => !s.$ref).forEach((s) => suivre(s, undefined, ''));
    assert.ok(noms.length > 180);
    assert.deepEqual(Object.keys(d.modifiers.edition.contexts), Object.keys(G.EDITIONS));
    assert.equal(d.modifiers.edition.default, 'clair');
});

test('Figma : un fichier par mode, mêmes noms, mêmes types, unités qu’il sait lire', () => {
    const formes = Object.keys(G.EDITIONS).map((e) => {
        const r = [];
        for (const [g, jetons] of Object.entries(JSON.parse(lire(`design/figma/inko-${e}.tokens.json`)))) {
            for (const [n, j] of Object.entries(jetons)) {
                r.push(`${g}/${n}:${j.$type}`);
                if (j.$type === 'dimension') assert.equal(j.$value.unit, 'px', n);
                if (j.$type === 'fontFamily') assert.equal(typeof j.$value, 'string', n);
            }
        }
        return r.sort();
    });
    for (const f of formes) assert.deepEqual(f, formes[0]);
    assert.ok(formes[0].length > 75);
});
