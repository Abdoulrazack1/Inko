'use strict';
// Une source peut répondre sans rien rendre : `track` y voit un succès. Deux
// listes vides de suite suffisent à le dire (page Sources, « ne renvoie rien »).
const { test } = require('node:test');
const assert = require('node:assert');
const sante = require('../lib/source-health');

const etat = (id) => sante.snapshot().find((s) => s.id === id);

test('des listes vides à la suite se comptent, même après des succès', async () => {
    for (let i = 0; i < 2; i++) { await sante.track('muette', async () => ({ results: [] }), 'populaires'); sante.recordVide('muette'); }
    assert.equal(etat('muette').oks, 2);
    assert.equal(etat('muette').videsDeSuite, 2);
    sante.recordRemplie('muette');
    assert.equal(etat('muette').videsDeSuite, 0);
    assert.equal(etat('muette').vides, 2, 'le total reste');
});

test('un lien de chapitre invalide ne met pas la source en panne', async () => {
    await assert.rejects(sante.track('lien', async () => { throw new Error('Identifiant de chapitre invalide'); }, 'texte'), (e) => e.status === 404);
    assert.ok(!etat('lien')?.fails);
});
