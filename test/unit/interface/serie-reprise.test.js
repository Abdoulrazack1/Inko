// FIC-16 : « Où en étais-tu ? » ne montre rien au-delà de l'endroit atteint.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

const R = () => loadScripts(['serie-reprise.js']).MHSerieReprise;

test('l’extrait s’arrête avant la phrase entamée et commence au début d’une phrase', () => {
    const texte = Array.from({ length: 60 }, (_, i) => `Phrase ${i + 1} du chapitre.`).join(' ');
    const e = R().extrait(texte, 50);
    assert.ok(e.length <= 340, `${e.length} caractères`);
    assert.match(e, /^Phrase \d+ du chapitre\./);
    assert.match(e, /du chapitre\.$/, 'la dernière phrase est entière');
    const derniere = Math.max(...[...e.matchAll(/Phrase (\d+)/g)].map((m) => +m[1]));
    assert.ok(derniere <= 31, `phrase ${derniere} montrée à la moitié d’un texte de 60`);
});

test('l’extrait d’un texte sans ponctuation se coupe à un mot, et dit qu’il est coupé', () => {
    const e = R().extrait(Array(300).fill('mot').join(' '), 100);
    assert.match(e, /^…mot /);
    assert.strictEqual(R().extrait('Court.', 100), 'Court.');
    assert.strictEqual(R().extrait('', 60), '');
});

test('la note d’un chapitre pas encore lu ne sort pas', () => {
    const notes = [
        { body: 'un', chapterNum: '1', createdAt: '2026-01-01' },
        { body: 'trois', chapterNum: 3, createdAt: '2026-01-03' },
        { body: 'neuf', chapterNum: '9', createdAt: '2026-01-09' },
        { body: '  ', chapterNum: '3', createdAt: '2026-01-10' },
        { body: 'sans chapitre : on ne sait pas ce qu’elle dévoile', createdAt: '2026-01-11' },
    ];
    assert.strictEqual(R().derniereNote(notes, 3).body, 'trois');
    assert.strictEqual(R().derniereNote(notes, 0.5), null);
});

test('le chapitre d’avant est le plus grand numéro en dessous, demis compris', () => {
    const c = [{ id: 'a', chapter: '10' }, { id: 'b', chapter: '10.5' }, { id: 'c', chapter: '11' }, { id: 'd', chapter: null }];
    assert.strictEqual(R().precedent(c, 11).id, 'b');
    assert.strictEqual(R().precedent(c, 10), null);
    assert.strictEqual(R().precedent(c, null), null);
});
