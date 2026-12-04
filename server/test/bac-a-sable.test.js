// TST-02 : le bac à sable des extensions (lib/bac-a-sable.js) n'était chargé
// par aucun test. Il déroule la chaîne complète sur UNE œuvre et doit désigner
// l'étape qui casse — sans jamais rien écrire.
'use strict';
process.env.NODE_ENV = 'test';
process.env.SANDBOX_STEP_TIMEOUT_MS = '150';
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const B = require('../lib/bac-a-sable');

const OEUVRE = { id: 'o1', title: 'Une œuvre' };
const manga = (surcharges = {}) => ({
    type: 'manga',
    async popular() { return { results: [OEUVRE] }; },
    async search({ q }) { return { results: [{ id: 'r-' + q, title: q }] }; },
    async getManga(id) { return { id, title: 'Une œuvre', cover: 'https://img.exemple/c.jpg', status: 'ongoing', tags: ['a', 'b'] }; },
    async getChapters() { return { results: [{ id: 'c3' }, { id: 'c2' }, { id: 'c1' }] }; },
    async getPages(cid) { return { pages: [`https://cdn.exemple/${cid}/1.jpg`, `https://cdn.exemple/${cid}/2.jpg`] }; },
    ...surcharges,
});

test('chaîne complète : quatre étapes, verdict complet, et le PREMIER chapitre essayé', async () => {
    let page;
    const r = await B.essayer(manga({ async getPages(cid) { page = cid; return [`https://cdn.exemple/${cid}/1.jpg`]; } }), '');
    assert.strictEqual(r.id, 'o1');
    assert.deepStrictEqual(r.etapes.map(e => [e.etape, e.ok]), [
        ['mise en avant', true], ['fiche de l’œuvre', true], ['liste des chapitres', true], ['pages du chapitre', true]]);
    assert.match(r.verdict, /^complet/);
    assert.strictEqual(page, 'c1', 'les listes vont du plus récent au plus ancien : on essaie le premier paru');
    assert.match(r.etapes[1].detail, /couverture, ongoing, 2 tag\(s\)/);
    assert.match(r.etapes[3].detail, /cdn\.exemple/);
    assert.ok(!JSON.stringify(r).includes('"valeur"'), 'rien d’interne ne fuit dans la réponse envoyée');
});

test('une requête nommée passe par la recherche', async () => {
    const r = await B.essayer(manga(), 'Berserk');
    assert.strictEqual(r.etapes[0].etape, 'recherche « Berserk »');
    assert.strictEqual(r.id, 'r-Berserk');
});

test('une source de livres qui expose AUSSI getPages lit le texte (cas Gutenberg)', async () => {
    const r = await B.essayer(manga({
        type: 'book',
        async getPages() { throw new Error('source de livres : utiliser getText()'); },
        async getText() { return { title: 'Ch. 1', content: 'x'.repeat(500) }; },
    }), '');
    assert.strictEqual(r.etapes[3].etape, 'texte du chapitre');
    assert.ok(r.etapes[3].ok);
    assert.strictEqual(r.etapes[3].detail, '500 caractères');
});

test('aucun chapitre : on s’arrête là et on le dit sans accuser la source', async () => {
    const r = await B.essayer(manga({ async getChapters() { return { chapters: [] }; } }), '');
    assert.strictEqual(r.etapes.length, 3);
    assert.strictEqual(r.etapes[2].ok, false);
    assert.match(r.etapes[2].detail, /langue réglée/);
    assert.strictEqual(r.verdict, 'partiel : liste des chapitres');
});

test('une étape qui ne répond pas est bornée dans le temps et nommée', async () => {
    const t0 = Date.now();
    const r = await B.essayer(manga({ getManga: () => new Promise(() => {}) }), '');
    assert.ok(Date.now() - t0 < 2000);
    assert.strictEqual(r.etapes[1].ok, false);
    assert.match(r.etapes[1].erreur, /fiche de l’œuvre : pas de réponse/);
    assert.ok(r.etapes[3].ok, 'les étapes suivantes continuent avec l’œuvre trouvée');
    assert.strictEqual(r.verdict, 'partiel : fiche de l’œuvre');
});

test('une source muette : la première étape échoue, le verdict le dit', async () => {
    const r = await B.essayer(manga({ async popular() { throw new Error('HTTP 503'); } }), '');
    assert.strictEqual(r.etapes.length, 1);
    assert.strictEqual(r.etapes[0].erreur, 'HTTP 503');
    assert.match(r.verdict, /^aucune étape ne passe/);
});

test('une liste sans identifiant n’est pas une réussite', async () => {
    const r = await B.essayer(manga({ async popular() { return [{ title: 'sans id' }]; } }), '');
    assert.strictEqual(r.etapes[0].ok, false);
    assert.match(r.etapes[0].detail, /pas d’`id`/);
});

test('source inconnue : erreur explicite', async () => {
    await assert.rejects(B.essayer(null, ''), /source inconnue/);
});

test('le bac à sable n’écrit rien : il ne charge même pas la base', () => {
    const charges = Object.keys(require.cache).map(f => path.relative(path.join(__dirname, '..'), f));
    assert.ok(!charges.some(f => /^config[\\/]db\.js$/.test(f)), charges.filter(f => !f.includes('node_modules')).join(', '));
});
