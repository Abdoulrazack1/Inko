'use strict';
// PER-12 : la mesure elle-même demande un émulateur (android-emulateur.yml).
// Ici, ce qu'elle en conclut : un contenu jamais apparu n'est pas « 0 ms ».
const test = require('node:test');
const assert = require('node:assert/strict');
const { depassements, mediane, PAGES } = require('../../scripts-ci/mesure-webview');

const tenu = () => Object.fromEntries(PAGES.map(p => [p.page, { contenu: p.budget.contenu, blocage: p.budget.blocage }]));

test('un budget tenu ne dit rien ; un dépassement dit la page, la grandeur et l’écart', () => {
    assert.deepEqual(depassements(tenu()), []);
    const r = tenu();
    r['bibliotheque.html'].blocage += 1;
    assert.equal(depassements(r).length, 1);
    assert.match(depassements(r)[0], /^bibliotheque\.html : blocage \d+ ms \(budget \d+\)$/);
});

test('une page absente ou jamais remplie échoue', () => {
    const r = tenu();
    r['chapitre.html'].contenu = null;
    assert.match(depassements(r)[0], /jamais apparu/);
    assert.equal(depassements({}).length, PAGES.length);
});

test('la médiane écarte un passage malheureux', () => {
    assert.equal(mediane([900, 120, 130]), 130);
});
