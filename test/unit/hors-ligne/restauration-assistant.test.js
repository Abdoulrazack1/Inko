// FEA-03 : l'assistant de restauration dit ce qui REVIENDRAIT, et avant
// quoi chaque instantané a été pris.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const P = fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'parametres.js'), 'utf8').replace(/\r\n/g, '\n');

function phraseRetour() {
    const m = /    function phraseRetour\(p\) \{[\s\S]*?\n    window\.MH\._phraseRetour = phraseRetour;/.exec(P);
    assert.ok(m, 'le bloc doit rester repérable');
    const win = { MH: {} };
    new Function('window', m[0])(win);
    return win.MH._phraseRetour;
}

test('497 séries perdues : on les nomme, on compte le reste', () => {
    const f = phraseRetour();
    const apercu = ['Berserk', 'Vagabond', 'Monster', 'Akira', 'Pluto', 'Gantz'];
    assert.strictEqual(f({ retour: { favorites: 497, readChapters: 0, apercu } }),
        '497 série(s) reviendraient : « Berserk », « Vagabond », « Monster », « Akira », « Pluto », « Gantz » et 491 autre(s).');
    assert.strictEqual(f({ retour: { favorites: 1, readChapters: 12, apercu: ['B'] } }),
        '1 série(s) reviendraient : « B » ; 12 chapitre(s) seraient de nouveau marqués lus.');
});

test('rien ne manque : chaîne vide (l’interface le dit sans proposer de restaurer) ; vieux serveur : null', () => {
    const f = phraseRetour();
    assert.strictEqual(f({ retour: { favorites: 0, readChapters: 0, apercu: [] } }), '');
    assert.strictEqual(f({ mine: { favorites: 3 } }), null);
});

test('chaque instantané dit avant quoi il a été pris', () => {
    for (const cle of ['retrait', 'restauration', 'import', 'maj', 'migration']) assert.match(P, new RegExp(`\\b${cle}: 'avant `));
    const bk = fs.readFileSync(path.join(ROOT, 'server', 'lib', 'backup.js'), 'utf8');
    assert.match(bk, /avant: avant \? avant\[1\] : null/);
});
