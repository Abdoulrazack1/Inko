// HUB-09 : les plantages de la page survivent au rechargement, et le
// diagnostic les montre. Rien n'est envoyé.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadGlobal } = require('../../helpers/dom');

test('une erreur non rattrapée et une promesse rejetée sont gardées sur l’appareil', () => {
    const w = loadGlobal();
    w.localStorage.removeItem('inko_plantages');
    const e = new w.Error('cannot read x of undefined');
    w.dispatchEvent(new w.ErrorEvent('error', { error: e, message: e.message }));
    w.MH.noterPlantage('promesse', new Error('refus'));
    const l = w.MH.plantages();
    assert.strictEqual(l.length, 2);
    assert.strictEqual(l[0].type, 'erreur');
    assert.strictEqual(l[0].msg, 'cannot read x of undefined');
    assert.strictEqual(l[0].page, 'accueil.html');
    assert.strictEqual(l[1].type, 'promesse');
    assert.match(l[1].pile, /rapport-plantage\.test\.js/);
    // Relu après « rechargement » : c'est le stockage, pas la mémoire.
    assert.strictEqual(JSON.parse(w.localStorage.getItem('inko_plantages')).length, 2);
    w.MH.effacerPlantages();
    assert.strictEqual(w.MH.plantages().length, 0);
});

test('une boucle qui plante ne chasse pas les autres, et la liste reste à vingt', () => {
    const w = loadGlobal();
    w.localStorage.removeItem('inko_plantages');
    w.MH.noterPlantage('erreur', new Error('premier'));
    for (let i = 0; i < 40; i++) w.MH.noterPlantage('erreur', new Error('boucle'));
    let l = w.MH.plantages();
    assert.strictEqual(l.length, 2);
    assert.strictEqual(l[1].n, 40);
    for (let i = 0; i < 30; i++) w.MH.noterPlantage('erreur', new Error('e' + i));
    l = w.MH.plantages();
    assert.strictEqual(l.length, 20);
    assert.strictEqual(l[19].msg, 'e29');
    // Une requête annulée n'est pas un plantage, un message vide non plus.
    w.MH.effacerPlantages();
    const ev = new w.Event('unhandledrejection');
    ev.reason = Object.assign(new Error('stop'), { name: 'AbortError' });
    w.dispatchEvent(ev);
    w.MH.noterPlantage('erreur', '');
    assert.strictEqual(w.MH.plantages().length, 0);
    // Un stockage illisible ne fait pas planter le gestionnaire.
    w.localStorage.setItem('inko_plantages', '{pas du json');
    assert.deepStrictEqual([...w.MH.plantages()], []);
    w.MH.effacerPlantages();
});

test('le diagnostic montre les plantages de l’appareil, et ceux du hub à l’administrateur', async () => {
    const w = loadGlobal({ api: { user: { role: 'admin' }, journalHub: async () => ({ lignes: [] }),
        plantagesHub: async () => ({ plantages: [{ t: '2026-12-20T10:00:00.000Z', type: 'exception', version: '2.6.1', message: 'ECONNRESET', pile: 'at a\nat b' }] }) } });
    w.localStorage.removeItem('inko_plantages');
    w.MH.noterPlantage('erreur', new Error('menu introuvable'));
    w.eval(require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'diagnostic.js'), 'utf8'));
    const texte = await w.MH.diagnostic.construire();
    assert.match(texte, /1 plantage\(s\) gardé\(s\) sur cet appareil/);
    assert.match(texte, /accueil\.html · erreur : menu introuvable/);
    assert.match(texte, /1 plantage\(s\) du hub/);
    assert.match(texte, /exception \(v2\.6\.1\) : ECONNRESET/);
    w.MH.effacerPlantages();
});
