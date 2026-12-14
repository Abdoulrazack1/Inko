// PER-01 / PER-06 — ce que le navigateur reçoit vraiment : minifié et compressé.
// Mesuré le 12 décembre 2026 : global.css 10,4 Ko, global.js sous le plafond.
// Un plafond dépassé demande un choix (sortir un module, retirer du code),
// pas de relever le nombre sans y penser.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { minifierJs, minifierCss } = require('../../../scripts/build/build-web.js');

const A = path.join(__dirname, '..', '..', '..', 'web', 'assets');
const ko = (code) => zlib.gzipSync(code, { level: 9 }).length / 1024;
const lire = (f) => fs.readFileSync(path.join(A, f), 'utf8');

for (const [f, plafond, minifier] of [
    ['css/global.css', 12, minifierCss],
    ['css/chapitre.css', 6.5, minifierCss],
    ['js/global.js', 34, minifierJs],
    ['js/chapitre.js', 20, minifierJs],
]) {
    test(`${f} livré : moins de ${plafond} Ko compressés`, () => {
        const p = ko(minifier(lire(f)));
        assert.ok(p < plafond, `${p.toFixed(1)} Ko`);
    });
}
