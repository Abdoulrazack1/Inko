// ============================================================
// test/unit/interface/echelle-typographique.test.js — sept tailles, et un cliquet
// ------------------------------------------------------------
// MESURE AVANT, sur l'ensemble des feuilles, des pages et des styles en
// ligne : **36 tailles distinctes pour 989 déclarations**, dont **838
// entassées entre 10 et 15 px** — onze tailles dans une bande de cinq
// pixels, demi-pixels compris (10,5 · 11,5 · 12,5 · 13,5 · 14,5).
//
//     13 px  147      11,5 px  95      10,5 px  27
//     12 px  143      13,5 px  60      18 px    25
//     12,5px 111      14 px    57      22 px    19
//     11 px  105      10 px    46      …
//
// À cette densité, deux tailles voisines ne se distinguent pas : elles ne
// hiérarchisent rien, elles font du bruit. C'est le défaut que la refonte
// appelle « 39 tailles dont 38 en dur », mesuré de près.
//
// Les sept pas sortent de la distribution réelle, pas d'un gabarit : chacun
// absorbe un amas mesuré. Le rapport entre les pas bas vaut 1,18 et non
// 1,25 — fitter la distribution évite de déplacer 461 déclarations d'un
// pixel pour la seule élégance de la progression. C'est un compromis, et il
// est écrit plutôt que caché.
//
// Vérifié dans le navigateur, page d'accueil puis bibliothèque :
//
//     jetons rendus            11 · 13 · 15 · 18 · 22 · 28 · 38
//     82 déclarations ramenées, 77 bougent d'au plus 1 px
//     les 5 autres             8,5→11 · 16→18 (×3) · 34→38
//     badge « 12 non lus »     76 × 22 px dans une carte de 118 — pas de
//                              débordement, et le texte repasse au-dessus
//                              du plancher de lisibilité
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..', '..');
const lire = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const GLOBAL = lire(path.join(RACINE, 'web', 'assets', 'css', 'global.css'));

const PAS = ['xs', 's', 'm', 'l', 'xl', '2xl', '3xl', '4xl'];

// UXD-06 : en `rem`, les titres entre deux bornes, le texte courant à 16 px
// au téléphone.
test('l’échelle suit la taille de texte choisie, et reste dans l’ordre à toute largeur', () => {
    const lire = (bloc) => Object.fromEntries([...bloc.matchAll(/--t-(xs|s|m|l|xl|2xl|3xl|4xl):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
    const base = lire(GLOBAL.slice(GLOBAL.indexOf('--t-xs:   .6875rem'), GLOBAL.indexOf('--r-trait:')));
    const tel = { ...base, ...lire(GLOBAL.match(/@media \(max-width: 640px\) \{\s*:root \{([^}]+)\}/)[1]) };
    const px = (v, l) => {
        const nb = (x) => x.trim().split(' + ').reduce((n, t) => n + (t.endsWith('rem') ? parseFloat(t) * 16 : parseFloat(t) * l / 100), 0);
        const c = v.match(/^clamp\((.+), (.+), (.+)\)$/);
        assert.match(v, /rem/, 'en rem, pas en px');
        return c ? Math.min(Math.max(nb(c[1]), nb(c[2])), nb(c[3])) : nb(v);
    };
    for (const largeur of [320, 390, 640, 641, 840, 1100, 1440, 2560]) {
        const e = largeur <= 640 ? tel : base;
        const t = PAS.map((k) => px(e[k], largeur));
        for (let i = 1; i < t.length; i++) assert.ok(t[i] > t[i - 1], `${largeur} px : ${t}`);
        assert.ok(t[0] >= 11, 'sous 11 px, un texte d’interface ne se lit plus');
        assert.strictEqual(t[2], largeur <= 640 ? 16 : 15);
    }
});

test('la feuille partagée ne porte plus aucune taille littérale', () => {
    // C'est la feuille chargée par les 24 pages : tant qu'elle contient des
    // littérales, l'échelle ne vaut que pour ce qu'on a bien voulu migrer.
    const restantes = GLOBAL.match(/font-size:\s*[0-9.]+px/g) || [];
    assert.deepEqual(restantes, [],
        'global.css doit passer entièrement par les jetons, vu : ' + restantes.join(', '));
    assert.ok(/font-size:\s*var\(--t-s\)/.test(GLOBAL), 'et s’en servir vraiment');
});

// ── Plus rien en dur ──
// Le cliquet partait de 907 tailles en pixels ; il est arrivé en bas.
const WEB = path.join(RACINE, 'web');
// Ces pages s'affichent sans global.css, donc sans les jetons.
const SANS_JETONS = new Set(['anilist.html', 'index.html', 'offline.html', 'barre-fenetre.js']);

function fichiers(d) {
    return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
        if (e.isDirectory()) return e.name === 'vendor' ? [] : fichiers(path.join(d, e.name));
        return /\.(css|js|html)$/.test(e.name) && !SANS_JETONS.has(e.name) ? [path.join(d, e.name)] : [];
    });
}

test('aucune taille de texte en pixels hors de l’échelle (les grands dessins exceptés)', () => {
    const fautes = [];
    for (const f of fichiers(WEB)) {
        const s = fs.readFileSync(f, 'utf8');
        for (const m of s.matchAll(/font-size: ?([0-9.]+)px/g)) {
            // 40 px et plus : un kanji ou un pictogramme d'écran vide, pas du texte.
            if (Number(m[1]) < 40) fautes.push(`${path.relative(WEB, f)}:${s.slice(0, m.index).split('\n').length} ${m[0]}`);
        }
    }
    assert.deepStrictEqual(fautes, [], 'emploie var(--t-xs) à var(--t-4xl)');
});

// UXD-01 : trente titres d'affiche avaient chacun leur `clamp()`, à quelques
// pixels près. Restent les chiffres géants et le mot à deviner, qui sont des dessins.
test('un titre fluide prend un pas de l’échelle, pas sa propre formule', () => {
    const DESSINS = [/\.st-card:first-child \.v/, /\.st-genres-part/, /\.mt-carte h2/, /\.hub-affiche h1/];
    const fautes = [];
    for (const f of fichiers(WEB)) {
        const s = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        for (const m of s.matchAll(/([^{};]+)\{[^{}]*?font-size: ?clamp\(/g)) {
            if (!DESSINS.some((d) => d.test(m[1]))) fautes.push(`${path.relative(WEB, f)} ${m[1].trim().slice(0, 60)}`);
        }
    }
    assert.deepStrictEqual(fautes, [], 'emploie var(--t-2xl), var(--t-3xl) ou var(--t-4xl)');
});
