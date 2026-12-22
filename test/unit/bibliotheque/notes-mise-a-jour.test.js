// DSK-02 — les notes de la release, lisibles avant d'installer.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { extraire } = require('../../helpers/extraire');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'mise-a-jour.js'), 'utf8');
const resumerNotes = new Function(extraire(SRC, '    function resumerNotes(corps) {') + 'return resumerNotes;')();

test('le Markdown d’une release devient quelques lignes lisibles (sans ses titres)', () => {
    const corps = [
        '## Nouveautés', '', '- **Lecteur** : le zoom tient au changement de page', '* Voir [la doc](https://x/y) pour les détails',
        '1. Catalogue OPDS pour `KOReader`', '> Note : redémarrage', '---', '<details>replié</details>',
        '**Full Changelog**: https://github.com/a/b/compare/v1...v2',
    ].join('\r\n');
    assert.deepStrictEqual(resumerNotes(corps), [
        'Lecteur : le zoom tient au changement de page', 'Voir la doc pour les détails',
        'Catalogue OPDS pour KOReader', 'Note : redémarrage', 'replié',
    ]);
});

test('au plus huit lignes, chacune bornée ; rien si le corps est vide', () => {
    assert.deepStrictEqual(resumerNotes(null), []);
    assert.deepStrictEqual(resumerNotes(''), []);
    const longues = Array.from({ length: 20 }, (_, i) => '- ligne ' + i + ' ' + 'x'.repeat(200)).join('\n');
    const r = resumerNotes(longues);
    assert.strictEqual(r.length, 8);
    assert.ok(r.every(l => l.length <= 140 && l.endsWith('…')));
});

test('la confirmation d’installation montre les notes', () => {
    assert.ok(SRC.includes(String.raw`'Ce qui change :\n' + notes.map(n => '• ' + n).join('\n')`));
    assert.match(SRC, /bar\.querySelector\('#updDl'\)\.onclick = \(\) => MH\.appUpdates\.install\(r\);/);
    assert.match(SRC, /localStorage\.setItem\(CLE_MAJ, JSON\.stringify\(\{ latest, notes, at: Date\.now\(\) \}\)\)/);
});
