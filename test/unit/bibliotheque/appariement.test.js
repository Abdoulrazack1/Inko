// ============================================================
// test/unit/bibliotheque/appariement.test.js — le moteur de migration (P0.5)
// ------------------------------------------------------------
// Ce module décide où atterrit la progression d'un lecteur quand sa source
// meurt. Une erreur ici ne plante rien : elle déplace 143 chapitres lus sur la
// mauvaise œuvre, en silence, et sans retour possible côté source d'origine.
// D'où une couverture volontairement tatillonne.
//
// Il vit dans `test/unit/` — donc dans le job `frontend-lint`, qui n'installe
// QUE les dépendances racine. C'est possible parce que `lib/appariement.js`
// n'en a aucune : ni base, ni réseau, ni express. C'était une raison de
// l'écrire ainsi.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');

const A = require(path.join(__dirname, '..', '..', '..', 'server', 'lib', 'appariement.js'));

// ── Numéros de chapitre ─────────────────────────────────────
test('normaliserNumero : les notations réelles des sources', () => {
    const cas = [
        ['143', 143], [143, 143], ['Chapitre 143', 143], ['Ch. 143', 143],
        ['143.5', 143.5], ['143,5', 143.5],          // virgule décimale (sources fr)
        ['143v2', 143], ['143V3', 143],              // réédition : même chapitre
        ['Chapitre 143 - Le duel', 143],
    ];
    for (const [entree, attendu] of cas) {
        assert.strictEqual(A.normaliserNumero(entree), attendu, `« ${entree} »`);
    }
});

test('normaliserNumero : rien de lisible → null, jamais un nombre inventé', () => {
    for (const v of [null, undefined, '', 'Extra', 'Hors-série', 'Épilogue', {}, NaN]) {
        assert.strictEqual(A.normaliserNumero(v), null, `« ${String(v)} » ne doit rien produire`);
    }
});

// ── Appariement ─────────────────────────────────────────────
test('apparierChapitres : reporte par NUMÉRO, pas par identifiant', () => {
    // Le cas réel : les identifiants n'ont aucun rapport d'une source à
    // l'autre. Seul le numéro fait le lien.
    const lus = [
        { chapterId: 'novelbin:c-1', chapter: 1 },
        { chapterId: 'novelbin:c-2', chapter: 2 },
        { chapterId: 'novelbin:c-143', chapter: 143 },
    ];
    const cibles = [
        { id: '01ABC-143', number: '143' },
        { id: '01ABC-2', number: 'Chapitre 2' },
        { id: '01ABC-1', number: '1' },
    ];
    const { reportes, absents } = A.apparierChapitres(lus, cibles);
    assert.strictEqual(reportes.length, 3);
    assert.strictEqual(absents.length, 0);
    const c143 = reportes.find(r => r.numero === 143);
    assert.strictEqual(c143.ancienId, 'novelbin:c-143');
    assert.strictEqual(c143.nouvelId, '01ABC-143');
});

test('apparierChapitres : un numéro absent en face est SIGNALÉ, pas rapproché', () => {
    // Rattacher 144 au chapitre 143 « le plus proche » ferait croire au lecteur
    // qu'il a lu un chapitre qu'il n'a pas lu — ou l'inverse.
    const lus = [{ chapterId: 'a', chapter: 143 }, { chapterId: 'b', chapter: 144 }];
    const cibles = [{ id: 'x', number: 143 }];
    const { reportes, absents } = A.apparierChapitres(lus, cibles);
    assert.strictEqual(reportes.length, 1);
    assert.deepStrictEqual(absents, [144]);
});

test('apparierChapitres : les hors-série ne se confondent pas avec l entier', () => {
    const lus = [{ chapterId: 'a', chapter: '143' }, { chapterId: 'b', chapter: '143.5' }];
    const cibles = [{ id: 'x', number: '143' }, { id: 'y', number: '143.5' }];
    const { reportes } = A.apparierChapitres(lus, cibles);
    assert.strictEqual(reportes.find(r => r.numero === 143).nouvelId, 'x');
    assert.strictEqual(reportes.find(r => r.numero === 143.5).nouvelId, 'y');
});

test('apparierChapitres : une réédition v2 retrouve bien son chapitre', () => {
    const { reportes } = A.apparierChapitres(
        [{ chapterId: 'a', chapter: '143v2' }], [{ id: 'x', number: '143' }]);
    assert.strictEqual(reportes.length, 1);
    assert.strictEqual(reportes[0].nouvelId, 'x');
});

test('apparierChapitres : entrées illisibles ou vides — aucun report hasardeux', () => {
    const { reportes, absents } = A.apparierChapitres(
        [{ chapterId: 'a', chapter: 'Épilogue' }, { chapterId: 'b', chapter: null }],
        [{ id: 'x', number: 1 }]);
    assert.deepStrictEqual(reportes, []);
    assert.deepStrictEqual(absents, []);
    assert.deepStrictEqual(A.apparierChapitres(null, null), { reportes: [], absents: [] });
    assert.deepStrictEqual(A.apparierChapitres([], []), { reportes: [], absents: [] });
});

// ── Score ───────────────────────────────────────────────────
test('scoreTitre : un titre exact bat toujours un titre qui le contient', () => {
    assert.ok(A.scoreTitre('Solo Leveling', 'Solo Leveling')
            < A.scoreTitre('Solo Leveling: Ragnarok', 'Solo Leveling'));
    assert.ok(A.scoreTitre('Solo Leveling: Ragnarok', 'Solo Leveling')
            < A.scoreTitre('Solo Apocalypse', 'Solo Leveling'));
    // La ponctuation disparaît dès la mise en mots : « one-piece » et
    // « One Piece » deviennent identiques, donc score 0.
    assert.strictEqual(A.scoreTitre('one-piece', 'One Piece'), 0, 'ponctuation et casse ignorées');
    // Le rang 1 sert au cas où c'est la SÉPARATION des mots qui diffère —
    // fréquent entre une source anglophone et une source francophone.
    assert.strictEqual(A.scoreTitre('OnePiece', 'One Piece'), 1);
});

test('classer : le meilleur candidat sort en tête, et le score est exposé', () => {
    const reference = { titre: 'Solo Leveling', chapitres: 200, annee: 2018 };
    const classes = A.classer([
        { source: 'weebcentral', titre: 'Na Honjaman Level-Up', chapitres: 201, annee: 2018 },
        { source: 'sushiscan',   titre: 'Solo Leveling',        chapitres: 200, annee: 2018 },
        { source: 'mangadex',    titre: 'Solo Leveling',        chapitres: 179, annee: 2018 },
    ], reference);

    assert.strictEqual(classes[0].source, 'sushiscan', 'titre exact + même compte de chapitres');
    assert.strictEqual(classes[1].source, 'mangadex',  'titre exact mais moins de chapitres');
    assert.strictEqual(classes[2].source, 'weebcentral', 'titre différent : dernier malgré le compte');
    assert.ok(classes.every(c => c.score >= 0 && c.score <= 100));
    assert.ok(classes[0].score > classes[2].score);
});

test('scoreCandidat : une donnée absente ne pénalise pas la source discrète', () => {
    const ref = { titre: 'Berserk', chapitres: 380, annee: 1989 };
    const complet = A.scoreCandidat({ titre: 'Berserk', chapitres: 380, annee: 1989 }, ref);
    const muet    = A.scoreCandidat({ titre: 'Berserk' }, ref);
    const faux    = A.scoreCandidat({ titre: 'Berserk', chapitres: 12, annee: 2020 }, ref);
    assert.ok(complet > muet, 'une correspondance vérifiée doit primer');
    assert.ok(muet > faux, 'une source qui ne dit rien vaut mieux qu une qui contredit');
});

test('scoreCandidat : le titre pèse plus que le reste réuni', () => {
    // Sinon une œuvre sans rapport, mais au bon nombre de chapitres et à la
    // bonne année, remonterait devant la bonne — exactement le genre de
    // proposition qu'un utilisateur pressé accepterait.
    const ref = { titre: 'Vinland Saga', chapitres: 200, annee: 2005 };
    const bon    = A.scoreCandidat({ titre: 'Vinland Saga' }, ref);
    const leurre = A.scoreCandidat({ titre: 'Vagabond', chapitres: 200, annee: 2005 }, ref);
    assert.ok(bon > leurre, `${bon} devrait dépasser ${leurre}`);
});

// ── Titres composites ───────────────────────────────────────
// Les sources francophones et chinoises publient le titre en plusieurs langues
// à la fois. Sur les 13 séries orphelines d'Inko, 8 sont dans ce cas — et ce
// sont précisément celles que la migration existe pour sauver. Chercher la
// chaîne entière ne donne rien : aucune autre source ne nomme l'œuvre ainsi.
test('variantesDeTitre : découpe un titre multilingue', () => {
    assert.deepStrictEqual(
        A.variantesDeTitre('Crazy Detective｜狂探'),
        ['Crazy Detective｜狂探', 'Crazy Detective', '狂探']);
    assert.deepStrictEqual(
        A.variantesDeTitre('Infinite Bloodcore | 无限血核'),
        ['Infinite Bloodcore | 无限血核', 'Infinite Bloodcore', '无限血核']);
});

test('variantesDeTitre : un titre simple reste seul', () => {
    assert.deepStrictEqual(A.variantesDeTitre('Solo Leveling'), ['Solo Leveling']);
    assert.deepStrictEqual(A.variantesDeTitre(''), []);
    assert.deepStrictEqual(A.variantesDeTitre(null), []);
});

test('variantesDeTitre : les variantes latines passent devant', () => {
    // L'appelant plafonne le nombre de requêtes. Sans ce tri, le plafond
    // coupait la variante ANGLAISE — la seule que les autres sources
    // connaissent. Cas mesuré, qui ne rendait aucun candidat pertinent.
    const v = A.variantesDeTitre('Laissez-moi Jouer en Paix｜Let me game in peace｜我只想安静地打游戏');
    assert.strictEqual(v[0], 'Laissez-moi Jouer en Paix｜Let me game in peace｜我只想安静地打游戏',
        'le composite complet reste en tête');
    assert.ok(v.slice(0, 3).includes('Let me game in peace'),
        'la variante anglaise doit tenir dans les trois premières');
    assert.strictEqual(v[v.length - 1], '我只想安静地打游戏', 'le pur non-latin ferme la marche');
});

test('variantesDeTitre : le dédoublonnage ne confond pas composite et partie latine', () => {
    // Piège rencontré : dédoublonner sur la forme NORMALISÉE rendait
    // « Crazy Detective｜狂探 » et « Crazy Detective » identiques, puisque la
    // normalisation retire les caractères non latins. Le découpage devenait
    // alors sans effet, sur le cas le plus fréquent.
    const v = A.variantesDeTitre('Crazy Detective｜狂探');
    assert.strictEqual(v.length, 3);
    assert.notStrictEqual(v[0], v[1]);
});

// ── TST-09 : les trous trouvés par scripts/qualite/mutations.js ──────────
test('scoreTitre : chaque barreau de l’échelle, dans l’ordre', () => {
    const cas = [
        ['Solo Leveling', 'solo leveling', 0],
        ['Solo-Leveling!', 'Sololeveling', 1],
        ['Solo Leveling Ragnarok', 'Solo Leveling', 2],
        ['Solo Levelings', 'Solo Leveling', 3],
        ['La Solo Leveling suite', 'Solo Leveling', 4],
        ['Voici Solo Leveling', 'Solo Leveling', 4],
        ['Antisolo Levelings', 'Solo Leveling', 5],
        ['Leveling up, solo', 'Solo Leveling', 6],
        ['Leveling', 'Solo Leveling', 7],
        ['Autre chose', 'Solo', 7],
    ];
    for (const [titre, q, attendu] of cas) assert.strictEqual(A.scoreTitre(titre, q), attendu, `${titre} / ${q}`);
});

test('scoreTitre : deux titres sans caractère latin ne sont PAS « identiques »', () => {
    // Une fois normalisés, 狂探 et 我只想 valent tous deux « ». Sans la garde,
    // n'importe quelle œuvre chinoise serait un appariement parfait.
    assert.strictEqual(A.scoreTitre('我只想安静地打游戏', '狂探'), 9);
    assert.strictEqual(A.scoreTitre('', ''), 9);
    assert.ok(A.scoreCandidat({ titre: '我只想' }, { titre: '狂探' }) < 20);
});

test('scoreCandidat : les points, au barème', () => {
    const ref = { titre: 'Solo Leveling', chapitres: 100, annee: 2018 };
    const note = (c, r = ref) => A.scoreCandidat({ titre: 'Solo Leveling', chapitres: 100, annee: 2018, ...c }, r);
    assert.strictEqual(note({}), 100);
    // Chapitres : écart relatif au plus grand des deux, nul à 50 %.
    assert.strictEqual(note({ chapitres: 90 }), 95);
    assert.strictEqual(note({ chapitres: 75 }), 88);
    assert.strictEqual(note({ chapitres: 125 }), 90);
    assert.strictEqual(note({ chapitres: 50 }), 75);
    assert.strictEqual(note({ chapitres: 10 }), 75, 'jamais de points négatifs');
    // Année : 15, 10, 5, puis rien.
    for (const [an, pts] of [[2017, 95], [2019, 95], [2016, 90], [2021, 90], [2022, 85], [1990, 85]]) assert.strictEqual(note({ annee: an }), pts, String(an));
    // Inconnu d'un côté OU de l'autre : 12 pour les chapitres, 7 pour l'année.
    for (const inconnu of [0, undefined, 'abc', -3, Infinity]) {
        assert.strictEqual(note({ chapitres: inconnu }), 87, 'chapitres ' + inconnu);
        assert.strictEqual(note({}, { ...ref, chapitres: inconnu }), 87, 'référence ' + inconnu);
        assert.strictEqual(note({ annee: inconnu }), 92, 'année ' + inconnu);
        assert.strictEqual(note({}, { ...ref, annee: inconnu }), 92, 'année de référence ' + inconnu);
    }
    assert.strictEqual(note({ chapitres: 1 }, { ...ref, chapitres: 1 }), 100, 'un seul chapitre est une information');
    assert.strictEqual(note({ annee: 1900 }), 92);
    assert.strictEqual(note({ annee: 1901 }, { ...ref, annee: 1901 }), 100);
    // Titre : 60 points, par septièmes.
    assert.strictEqual(note({ titre: 'Solo Leveling Ragnarok' }), 83);
    assert.strictEqual(note({ titre: 'Rien à voir' }), 40);
});

test('classer : à note égale, le titre le plus proche ; liste absente → vide', () => {
    assert.deepStrictEqual(A.classer(null, { titre: 'x' }), []);
    const egaux = A.classer([{ titre: 'Autre chose', id: 'loin' }, { titre: '', id: 'vide' }], { titre: 'Solo' });
    assert.strictEqual(egaux[0].score, egaux[1].score);
    // 60 - 26 = 34 : un titre moins bon rattrapé exactement par les chapitres.
    const ref = { titre: 'Solo', chapitres: 100, annee: 2018 };
    const r = A.classer([
        { id: 'moins-bon-titre', titre: 'Le Solo noir', chapitres: 100, annee: 2018 },
        { id: 'bon-titre', titre: 'Solos', chapitres: 84, annee: 2018 },
    ], ref);
    assert.strictEqual(r[0].score, r[1].score, 'cas construit pour être à égalité');
    assert.strictEqual(r[0].id, 'bon-titre');
});

test('apparierChapitres : doublons, numéros vides et ordre des absents', () => {
    const r = A.apparierChapitres(
        [{ chapterId: 'a', chapter: 10 }, { chapterId: 'a2', chapter: '10v2' }, { chapterId: 'b', chapterNumber: 9 }, { chapterId: 'c', chapter: 2 }, { chapterId: 'x', chapter: 'prologue' }, { chapterId: 'd', chapter: 30 }],
        [{ id: 'N10', number: 10 }, { id: 'N10-vieux', number: '10v1' }, { id: 'P', number: 'prologue' }, { chapterId: 'N30', chapter: 30 }],
    );
    assert.deepStrictEqual(r.reportes, [
        { numero: 10, ancienId: 'a', nouvelId: 'N10' },
        { numero: 30, ancienId: 'd', nouvelId: 'N30' },
    ]);
    assert.deepStrictEqual(r.absents, [2, 9]);
    assert.strictEqual(A.normaliserNumero(0), 0);
    assert.strictEqual(A.normaliserNumero(-1), -1, 'un nombre passe tel quel');
    assert.strictEqual(A.normaliserNumero(NaN), null);
    assert.strictEqual(A.normaliserNumero(undefined), null);
});

test('motCle : le plus long mot du titre, s’il est assez long (MBM-04)', () => {
    assert.strictEqual(A.motCle('Yotsuba to!'), 'yotsuba');
    assert.strictEqual(A.motCle('Le petit robot'), 'petit', 'cinq lettres suffisent, et le premier l’emporte à égalité');
    assert.strictEqual(A.motCle('Sakura Yukata'), 'sakura');
    assert.strictEqual(A.motCle('Air Gear'), '', 'quatre lettres ramèneraient n’importe quoi');
    assert.strictEqual(A.motCle('Berserk'), '', 'un seul mot : le titre entier a déjà été cherché');
    assert.strictEqual(A.motCle(''), '');
});

test('porteLeMot : le mot entier, pas un morceau', () => {
    assert.strictEqual(A.porteLeMot('Yotsuba&!', 'yotsuba'), true);
    assert.strictEqual(A.porteLeMot('Yotsubato', 'yotsuba'), false);
});
