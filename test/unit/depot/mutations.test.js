// TST-09 : l'outil de mutation fausse bien ce qu'il annonce, et seulement ça.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { muter, appliquer, MODULES } = require('../../../scripts/qualite/mutations');

test('mutations : chaque règle produit un code différent et toujours analysable', () => {
    const code = "function f(a, b) { if (a > 1 && !b) return true; return 'x' + a; }\nmodule.exports = f;";
    const mutes = muter(code).map(m => appliquer(code, m));
    for (const attendu of ['a >= 1', 'a > 2', '|| !b', '&& b)', 'if (true)', 'if (false)', 'return false', 'return null']) {
        assert.ok(mutes.some(c => c.includes(attendu)), attendu);
    }
    assert.ok(!mutes.some(c => c.includes("'x' - a")), 'une concaténation n’est pas une somme');
    for (const c of mutes) { assert.notStrictEqual(c, code); assert.doesNotThrow(() => new (require('vm').Script)(c)); }
});

test('mutations : les modules suivis et leurs tests existent, avec un seuil', () => {
    for (const [nom, m] of Object.entries(MODULES)) {
        for (const f of [m.fichier, ...m.tests]) assert.ok(fs.existsSync(path.join(__dirname, '..', '..', '..', f)), `${nom} : ${f}`);
        assert.ok(m.seuil >= 80, `${nom} : seuil trop bas pour servir`);
    }
});
