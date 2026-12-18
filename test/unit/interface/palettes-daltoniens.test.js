// ============================================================
// A11-08 — palettes pour daltoniens, mesurées sur le CSS réel.
// Sous le dichromatisme visé, réussi/erreur et réussi/information restent
// distincts (distance CIE76 ≥ 20, la même borne que signaux-non-colores),
// et chaque teinte de texte garde 4,5:1 sur les fonds de son thème.
// ============================================================
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const CSS = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'css', 'global.css'), 'utf8');
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const slin = (c) => {
    const v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(v * 255)));
};
const RGB2LMS = [[0.31399022, 0.63951294, 0.04649755],
                 [0.15537241, 0.75789446, 0.08670142],
                 [0.01775239, 0.10944209, 0.87256922]];
const LMS2RGB = [[5.47221206, -4.6419601, 0.16963708],
                 [-1.1252419, 2.29317094, -0.1678952],
                 [0.02980165, -0.19318073, 1.16364789]];
const SIM = {
    deuteranopie: [[1, 0, 0], [0.9513092, 0, 0.04866992], [0, 0, 1]],
    protanopie:   [[0, 1.05118294, -0.05116099], [0, 1, 0], [0, 0, 1]],
    tritanopie:   [[1, 0, 0], [0, 1, 0], [-0.86744736, 1.86727089, 0]],
};
const TYPES = Object.keys(SIM);
const mul = (M, v) => M.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const simule = (h, type) => mul(LMS2RGB, mul(SIM[type], mul(RGB2LMS, hex(h).map(lin)))).map(slin);

function lab([r, g, b]) {
    const [R, G, B] = [r, g, b].map(lin);
    let X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
    let Y = (R * 0.2126 + G * 0.7152 + B * 0.0722);
    let Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    [X, Y, Z] = [f(X), f(Y), f(Z)];
    return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
}
const dE = (a, b) => { const A = lab(a), B = lab(b); return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]); };
const lum = (h) => { const [r, g, b] = hex(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contraste = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const distance = (a, b, type) => dE(simule(a, type), simule(b, type));

/** Les variables d'un bloc dont le sélecteur commence par `sel`. */
function bloc(sel) {
    const i = CSS.indexOf(sel);
    assert.ok(i >= 0, 'bloc absent : ' + sel);
    const corps = CSS.slice(CSS.indexOf('{', i) + 1, CSS.indexOf('\n}', i));
    return Object.fromEntries([...corps.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2].toLowerCase()]));
}
const RACINE = bloc(':root {');
const SOMBRE = { ...RACINE, ...bloc('html[data-theme="dark"] {') };
const FONDS = {
    clair: [RACINE.bg, RACINE.bg2, RACINE.bg3],
    sombre: [SOMBRE.bg, SOMBRE.bg2, SOMBRE.bg3, '#000000'],
};
const PALETTES = {
    'rouge-vert': { types: ['deuteranopie', 'protanopie'] },
    'bleu-jaune': { types: ['tritanopie'] },
};

for (const [nom, { types }] of Object.entries(PALETTES)) {
    const commun = bloc(`html[data-daltonisme="${nom}"]:not([data-theme="contrast"]) {`);
    const sombre = bloc(`html[data-daltonisme="${nom}"][data-theme="amoled"] {`);
    const clair = { ...RACINE, ...commun }, nuit = { ...RACINE, ...SOMBRE, ...commun, ...sombre };

    test(`${nom} : réussi, erreur et information se distinguent`, () => {
        for (const type of types) {
            for (const [theme, v] of [['clair', clair], ['sombre', nuit]]) {
                for (const [a, b] of [['green', 'red'], ['green', 'blue']]) {
                    for (const suffixe of ['', '-text']) {
                        const d = distance(v[a + suffixe], v[b + suffixe], type);
                        assert.ok(d >= 20, `${nom}, ${type}, ${theme} : --${a}${suffixe} et --${b}${suffixe} à ${d.toFixed(1)}`);
                    }
                }
            }
        }
    });

    test(`${nom} : chaque texte garde 4,5:1`, () => {
        for (const [theme, v] of [['clair', clair], ['sombre', nuit]]) {
            for (const c of ['green', 'blue', 'red', 'amber']) {
                for (const f of FONDS[theme]) {
                    const r = contraste(v[c + '-text'], f);
                    assert.ok(r >= 4.5, `${nom}, ${theme} : --${c}-text sur ${f} à ${r.toFixed(2)}`);
                }
            }
        }
    });
}

test('la palette d’origine confondait bien ces paires (sinon ce réglage ne sert à rien)', () => {
    assert.ok(distance(SOMBRE['green-text'], SOMBRE['red-text'], 'deuteranopie') < 20);
    assert.ok(distance(RACINE['green-text'], RACINE['blue-text'], 'tritanopie') < 20);
});
