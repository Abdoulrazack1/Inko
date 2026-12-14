// TST-01 — chaque module critique garde un test qui l'EXÉCUTE.
// La liste est celle de docs/guides/tests.md : une seule source.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { inventaire, modulesExecutes } = require('../../../scripts/qualite/classer-tests');
const RACINE = path.join(__dirname, '..', '..', '..');

test('les modules critiques ont chacun un test de comportement', () => {
    const lignes = [...fs.readFileSync(path.join(RACINE, 'docs', 'guides', 'tests.md'), 'utf8').matchAll(/^\| `([\w-]+\.js)` \|[^|]*\| `([^`]+)` \|/gm)];
    assert.ok(lignes.length >= 9, 'le tableau de docs/guides/tests.md est lisible');
    const tests = inventaire();
    const executes = modulesExecutes(tests);
    for (const [, module, fichier] of lignes) {
        assert.ok(fs.existsSync(path.join(RACINE, 'web', 'assets', 'js', module)), `${module} n'existe plus`);
        const t = tests.find((x) => x.fichier === fichier);
        assert.ok(t, `${fichier} n'existe plus : ${module} n'a plus de test`);
        assert.notEqual(t.classe, 'décision', `${fichier} ne fait que lire le source`);
        assert.ok(executes[module]?.has(fichier), `${fichier} n'exécute pas ${module}`);
    }
});
