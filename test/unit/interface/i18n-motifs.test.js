// Les motifs de traduction (textes à nombre variable) : cinq avaient perdu
// leurs barres obliques — « (d+) » au lieu de « (\d+) » — et ne reconnaissaient
// plus rien, sans erreur ni avertissement.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { patterns } = require('../../../web/assets/i18n/en.json');
const traduire = (t) => { for (const [m, r] of patterns) if (new RegExp(m).test(t)) return t.replace(new RegExp(m), r); return null; };

test('aucun motif n’a perdu ses échappements', () => {
    assert.deepStrictEqual(patterns.map(([m]) => m).filter((m) => /(^|[^\\])\(?\bd\+|[^\\]\(s\)/.test(m)), []);
});

test('les textes que ces motifs visent sont traduits', () => {
    assert.equal(traduire('Toutes les séries (12)'), 'All series (12)');
    assert.equal(traduire('Lecture — 3 note(s)'), 'Lecture — 3 note(s)');
    assert.match(traduire('Notifications — 4 non lues'), /4/);
    assert.equal(traduire('— 1 série avec des chapitres non lus'), '— 1 series with unread chapters');
});

test('chaque motif est une paire : la suite d’un tableau plus long était ignorée', () => {
    const motifs = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '../../../web/assets/i18n/en.json'), 'utf8')).patterns;
    assert.deepStrictEqual(motifs.filter((m) => m.length !== 2), []);
    for (const [re] of motifs) assert.doesNotThrow(() => new RegExp(re), re);
});
