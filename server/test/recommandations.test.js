// SOC-04 : le texte d'une recommandation et le garde-fou d'envoi.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const reco = require('../lib/recommandations');

test('le message dit qui recommande quoi, avec le mot, et pointe vers la fiche', () => {
    const m = reco.message({ de: 'Alex', titre: 'Berserk', mangaId: 'a b', source: 'weebcentral', mot: '  Lis-le la nuit  ', cover: 'https://x.test/c.jpg' });
    assert.strictEqual(m.type, 'recommandation');
    assert.strictEqual(m.title, 'Alex te recommande « Berserk »');
    assert.strictEqual(m.body, 'Lis-le la nuit');
    assert.strictEqual(m.link, '/serie.html?id=a%20b&source=weebcentral');
    assert.strictEqual(m.actor, 'Alex');
    assert.strictEqual(m.image, 'https://x.test/c.jpg');
});

test('sans mot ni titre, un texte par défaut ; le mot est borné', () => {
    const m = reco.message({ de: 'Alex', mangaId: 'x' });
    assert.strictEqual(m.title, 'Alex te recommande « une série »');
    assert.strictEqual(m.body, 'Sans un mot : juste la série.');
    assert.strictEqual(reco.message({ de: 'A', mangaId: 'x', mot: 'y'.repeat(400) }).body.length, reco.MOT_MAX);
});

test('au-delà du quota du jour, refus 429 sans notification', async () => {
    let envoyes = 0;
    const pool = { query: async (sql) => (/FROM users/.test(sql) ? [[{ id: 2 }]] : [[{ n: reco.PAR_JOUR }]]) };
    const r = await reco.recommander(pool, { id: 1, username: 'A' }, { destinataire: 2, mangaId: 'x' }, async () => { envoyes++; });
    assert.strictEqual(r.statut, 429);
    assert.strictEqual(envoyes, 0);
});

test('DEC-08 : l’alerte d’une recherche ne pointe que vers une recherche', () => {
    const m = reco.alerteRecherche({ nom: 'Seinen terminés', nombre: 5, lien: '/recherche.html?q=berserk&st=completed', exemples: ['A', 'B', 'C'] });
    assert.strictEqual(m.type, 'recherche_alerte');
    assert.strictEqual(m.title, '« Seinen terminés » : 5 nouveautés');
    assert.strictEqual(m.body, 'A, B, C…');
    assert.strictEqual(m.groupKey, 'recherche:Seinen terminés');
    assert.strictEqual(reco.alerteRecherche({ nom: 'x', nombre: 1, lien: '/recherche.html?q=x' }).title, '« x » : 1 nouveauté');
    // DEC-14 : un auteur suivi mène à sa page.
    const a = reco.alerteRecherche({ nom: 'Aki Mori', nombre: 2, lien: '/auteur.html?nom=Aki%20Mori', exemples: ['Ciel de cendres'] });
    assert.deepStrictEqual([a.title, a.body, a.link], ['Aki Mori : 2 nouvelles œuvres', 'Ciel de cendres…', '/auteur.html?nom=Aki%20Mori']);
    assert.strictEqual(reco.alerteRecherche({ nom: 'Aki Mori', nombre: 1, lien: '/auteur.html?nom=Aki%20Mori' }).title, 'Aki Mori : 1 nouvelle œuvre');
    for (const lien of ['https://ailleurs.test/recherche.html?q=x', '/serie.html?id=1', 'javascript:alert(1)', '/recherche.html?q="><script>']) {
        assert.strictEqual(reco.alerteRecherche({ nom: 'x', nombre: 1, lien }), null, lien);
    }
});
