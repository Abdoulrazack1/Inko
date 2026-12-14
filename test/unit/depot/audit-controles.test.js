// L'audit des contrôles dure trente-cinq minutes : ce qu'il CONCLUT se
// vérifie ici, sans navigateur (audit TST-10).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { sansClic, conclure, origine404 } = require('../../helpers/audit-controles/verdict.js');
const { adresseDe, resumer } = require('../../helpers/audit-controles/parcours.js');
const { composer } = require('../../helpers/audit-controles/rapport.js');

const BASE = 'http://h';
const etat = (x = {}) => ({ url: BASE + '/a.html', noeuds: 100, texte: 1, dialogues: 0, classes: 1, focus: 'BODY#', defilement: 0, ...x });

test('conclure : chaque effet a son verdict, et le bruit n’en est pas un', () => {
    const c = (x, o) => conclure(etat(), etat(x), { base: BASE, ...o });
    assert.strictEqual(c({}), 'INERTE');
    assert.strictEqual(c({ noeuds: 102, defilement: 24 }), 'INERTE');
    assert.strictEqual(c({ noeuds: 103 }), 'AGIT (page modifiée)');
    assert.strictEqual(c({ texte: 2 }), 'AGIT (page modifiée)');
    assert.strictEqual(c({ classes: 2 }), 'AGIT (page modifiée)');
    assert.strictEqual(c({ dialogues: 1, noeuds: 150 }), 'AGIT (panneau)');
    assert.strictEqual(c({ focus: 'MAIN#main' }), 'AGIT (focus déplacé)');
    assert.strictEqual(c({ defilement: 25 }), 'AGIT (défilement)');
    assert.strictEqual(c({}, { rechargee: true }), 'RECHARGE LA PAGE');
    // Naviguer fait aussi disparaître la sentinelle : l'adresse l'emporte.
    assert.strictEqual(c({ url: BASE + '/b.html?x=1' }, { rechargee: true }), 'NAVIGUE → b.html?x=1');
});

test('sansClic : un contrôle destructif n’est jamais actionné, quoi qu’il soit d’autre', () => {
    assert.strictEqual(sansClic({ destructif: true, dejaActif: true, memePage: true }), 'ÉVITÉ (destructif)');
    assert.strictEqual(sansClic({ nouvelOnglet: true }), 'OUVRE UN ONGLET');
    assert.strictEqual(sansClic({ dejaActif: true }), 'DÉJÀ ACTIF (non mesurable)');
    assert.strictEqual(sansClic({ listeNative: true }), 'LISTE (non mesurable)');
    assert.strictEqual(sansClic({}), null);
});

test('origine404 : paquet, API et sites tiers ne se confondent pas', () => {
    assert.deepStrictEqual(origine404(BASE + '/assets/x.png', BASE), { genre: 'interne', chemin: '/assets/x.png' });
    assert.strictEqual(origine404(BASE + '/api/users/profile/demo', BASE).genre, 'api');
    assert.strictEqual(origine404('https://ailleurs.test/genres/page/9', BASE).chemin, 'ailleurs.test/genres/page/9');
});

test('adresseDe : la fiche et le lecteur reçoivent de vraies données', () => {
    const reel = { manga: 'm 1', chapitre: 'c1', source: 'mangadex' };
    assert.strictEqual(adresseDe({ slug: 'serie', besoin: 'serie' }, reel), '/serie.html?id=m+1&source=mangadex');
    assert.strictEqual(adresseDe({ slug: 'lecture', besoin: 'chapitre' }, reel), '/lecture.html?manga=m+1&chapter=c1&source=mangadex');
    assert.strictEqual(adresseDe({ slug: 'u', requete: '?u=demo' }, reel), '/u.html?u=demo');
    assert.strictEqual(adresseDe({ slug: 'serie', besoin: 'serie' }, {}), '/serie.html');
});

test('rapport : seul ce qui est inerte dans tous les modes est « à corriger »', () => {
    const ctl = (libelle, verdict) => ({ libelle, tag: 'button', verdict, sansNom: libelle === '|' });
    const page = (controles) => ({ slug: 'a', controles, erreurs: [], absents: [], api404: [], tiers: [] });
    const { texte, communs } = composer([
        { mode: 'autonome', base: BASE, resultats: [page([ctl('Mort', 'INERTE'), ctl('Hub', 'INERTE'), ctl('|', 'INERTE')]), { slug: 'b', erreurNav: 'délai', controles: [] }] },
        { mode: 'hub', base: BASE, resultats: [page([ctl('Mort', 'INERTE'), ctl('Hub', 'AGIT (panneau)'), ctl('|', 'AGIT (panneau)')])] },
    ]);
    assert.strictEqual(communs, 1);
    const section = (t) => texte.split('## ' + t)[1].split('\n## ')[0];
    assert.match(section('À corriger'), /\| `a` \| Mort \|/);
    assert.doesNotMatch(section('À corriger'), /Hub \|/);
    assert.match(section('Dépend du hub'), /\| `a` \| Hub \|/);
    assert.match(section('Sans nom accessible'), /`\\\|`/, 'un pictogramme « | » ne casse pas le tableau');
    assert.match(texte, /1 page\(s\) n’ont pas été auditées/);
});

test('resumer : une page sautée se voit dans le journal', () => {
    assert.match(resumer({ slug: 'a', erreurNav: 'délai dépassé' }), /⚠ page non auditée — délai dépassé/);
    assert.match(resumer({ slug: 'a', controles: [{ verdict: 'INERTE' }], erreurs: [], absents: ['/x'] }), /1 contrôles · 1 inertes · 1 ACTIF 404$/);
});
