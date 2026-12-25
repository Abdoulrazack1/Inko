'use strict';
// SOC-08 : la même page sur deux écrans. Le registre est en mémoire : pas de base.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const D = require('../lib/lecture-a-deux');

const NORA = { id: 1, nom: 'Nora' }, ALEX = { id: 2, nom: 'Alex' };
const lieu = () => ({ manga: 'm1', source: 'essai', chapitre: 'c1', page: 3 });
beforeEach(() => D._seances.clear());
/** Est-elle encore en attente ? */
const enAttente = async (p) => (await Promise.race([p.then(() => false, () => false), new Promise((ok) => { setTimeout(() => ok(true), 20); })]));

test('un code, une entrée, et la page tournée arrive de l’autre côté', async () => {
    const n = D.ouvrir(NORA, lieu());
    assert.match(n.code, /^[A-HJKMNP-Z2-9]{6}$/);
    const attente = D.attendre(n.code, n.moi, n.v);
    const a = D.rejoindre(ALEX, ` ${n.code.toLowerCase()} `);
    assert.deepEqual([a.lieu, a.autres, a.deMoi, a.par], [lieu(), [{ nom: 'Nora' }], false, 'Nora']);
    const vu = await attente;
    assert.deepEqual([vu.autres, vu.deMoi], [[{ nom: 'Alex' }], true]);

    const suite = D.attendre(n.code, n.moi, vu.v);
    assert.equal(await enAttente(suite), true, 'rien n’a bougé : la demande reste ouverte');
    D.aller(n.code, a.moi, { chapitre: 'c1', page: 4 });
    const r = await suite;
    assert.deepEqual([r.lieu.page, r.par, r.deMoi], [4, 'Alex', false]);
    const v = r.v;
    assert.equal(D.aller(n.code, n.moi, { chapitre: 'c1', page: 4 }).v, v, 'redire la même page ne réveille personne');
    assert.equal(D.aller(n.code, n.moi, { chapitre: 'c2', page: 1 }).lieu.manga, 'm1');
});

test('le code ne suffit pas : il faut y être entré, et une séance finie le dit', async () => {
    const n = D.ouvrir(NORA, lieu()), a = D.rejoindre(ALEX, n.code);
    for (const f of [() => D.aller(n.code, 'inventé', { chapitre: 'c1', page: 9 }), () => D.rejoindre(ALEX, 'ZZZZZZ')]) assert.throws(f, (e) => e.status === 404);
    const attente = D.attendre(n.code, a.moi, D.aller(n.code, a.moi, lieu()).v);
    D.quitter(n.code, a.moi);
    await assert.rejects(attente, (e) => e.code === 'SEANCE_FINIE');
    D.quitter(n.code, 'inventé');
    D.quitter(n.code, n.moi);
    assert.equal(D._seances.size, 0, 'le dernier parti, il n’en reste rien');
});

test('le même compte sur deux appareils ne lit pas son propre nom', () => {
    const n = D.ouvrir(NORA, lieu());
    assert.deepEqual(D.rejoindre(NORA, n.code).autres, [{ nom: null }]);
    for (let i = 2; i < D.PLACES; i++) D.rejoindre(ALEX, n.code);
    assert.throws(() => D.rejoindre(ALEX, n.code), (e) => e.status === 409);
});

test('un écran sans nouvelle est oublié ; un écran qui attend ne l’est pas', async () => {
    const n = D.ouvrir(NORA, lieu()), a = D.rejoindre(ALEX, n.code), plusTard = Date.now() + D.ABSENT_MS + 1000;
    let finir;
    const attente = D.attendre(n.code, n.moi, D.aller(n.code, n.moi, lieu()).v, (f) => { finir = f; });
    D.balayer(plusTard);
    assert.deepEqual((await attente).autres, []);
    assert.throws(() => D.aller(n.code, a.moi, { chapitre: 'c1', page: 1 }), (e) => e.code === 'SEANCE_FINIE');
    finir();   // la connexion se coupe après la réponse : sans effet
    D.balayer(plusTard + D.ABSENT_MS);
    assert.equal(D._seances.size, 0);
});

test('une seule demande par écran : la nouvelle remplace l’ancienne, et le délai la rend', async () => {
    const n = D.ouvrir(NORA, lieu());
    const un = D.attendre(n.code, n.moi, n.v), deux = D.attendre(n.code, n.moi, n.v, null, 30);
    assert.equal((await un).v, n.v);
    assert.equal((await deux).v, n.v);
});
