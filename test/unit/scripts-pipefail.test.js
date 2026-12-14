'use strict';
// `commande | grep -q` ment sous `pipefail` : grep s'arrête au premier
// résultat, la commande échoue sur le tuyau fermé, et le tube rend « pas
// trouvé ». Le contrôle Android 15 niait ainsi un écran bien affiché (MOB-07).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const CI = path.join(__dirname, '..', '..', 'scripts-ci');

test('aucun script sous pipefail n’envoie un tube dans grep -q', () => {
    // scripts-ci/ est rangé par thème : on descend dans les sous-dossiers.
    const lister = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (
        e.isDirectory() ? lister(path.join(dir, e.name)) : [path.join(dir, e.name)]));
    const scripts = lister(CI).filter((f) => f.endsWith('.sh'))
        .map((f) => [path.relative(CI, f), fs.readFileSync(f, 'utf8')])
        .filter(([, s]) => /^set .*pipefail/m.test(s));
    assert.ok(scripts.length >= 1, 'le test ne regarde plus rien');
    for (const [f, s] of scripts) {
        s.split(/\r?\n/).forEach((l, i) => {
            if (/^\s*#/.test(l)) return;
            assert.doesNotMatch(l, /\|\s*grep\s+-\w*q/, `${f}:${i + 1}`);
        });
    }
});
