// test/unit/mobile/sauvegardes-seules.test.js — combien de copies le téléphone garde (MBM-05)
// Le parcours entier est dans test/e2e/app-sans-pc.spec.js.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(JS, 'sauvegardes-seules.js'), 'utf8'), { window, Date, JSON, Set, Map });
const { _aRetirer } = window.InkoSauvegardesSeules;

const copie = (jours, avant = null) => ({ cle: `${avant || 'jour'}-${jours}`, at: new Date(Date.UTC(2026, 11, 25) - jours * 86400e3).toISOString(), avant });

test('une copie par jour pendant quatre mois : sept jours, puis quatre semaines', () => {
    let liste = [];
    for (let j = 120; j >= 0; j--) {
        liste = [copie(j), ...liste];
        const trop = new Set(_aRetirer(liste));
        liste = liste.filter((c) => !trop.has(c.cle));
        assert.ok(liste.length <= 11, `${liste.length} copies`);
    }
    assert.deepEqual(liste.slice(0, 7).map((c) => c.cle), [0, 1, 2, 3, 4, 5, 6].map((j) => 'jour-' + j));
    const ages = liste.slice(7).map((c) => Number(c.cle.split('-')[1]));
    assert.equal(ages.length, 4, 'une copie pour chacune des quatre semaines d’avant');
    assert.ok(ages[3] >= 21, `la plus ancienne n’a que ${ages[3]} jours`);
});

test('les copies prises avant un geste ne chassent pas celles du jour', () => {
    const liste = [...Array.from({ length: 9 }, (_, i) => copie(i / 100, 'retour')), copie(1), copie(2)];
    assert.deepEqual([..._aRetirer(liste)], ['retour-0.05', 'retour-0.06', 'retour-0.07', 'retour-0.08']);
});
