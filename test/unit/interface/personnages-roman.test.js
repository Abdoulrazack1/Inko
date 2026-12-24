// ROM-17 : les noms d'un roman, relevés sur l'appareil. Le parcours est dans
// test/e2e/personnages-roman.spec.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('../../helpers/dom');

const w = loadScripts(['noms-du-texte.js', 'personnages.js'], { html: '<body></body>', url: 'http://localhost/lecture.html' });
const { relever } = w.MHNoms, { trouver } = w.MHPersonnages;
/** Des tableaux d'ici, pas de la page : `deepEqual` compare aussi leur origine. */
const reunir = (...a) => Array.from(w.MHNoms.reunir(...a), (x) => ({ ...x, formes: [...x.formes], chapitres: [...x.chapitres] }));
const chapitre = (rang, langue, paragraphes, ajoutes) => ({ id: 'c' + rang, rang, titre: 'Chapitre ' + rang, noms: relever(paragraphes, langue, ajoutes) });
/** { nom: type } de ce que donnent ces paragraphes. */
const lus = (langue, paragraphes) => Object.fromEntries(reunir([chapitre(1, langue, paragraphes)]).map((x) => [x.affiche, x.type]));

const TEXTES = {
    en: [['The rain had not stopped when Lin Feng reached Black Pine Village.', '“You are late,” said Elder Mo. Lin Feng bowed.', 'Feng looked at the road back to Black Pine Village. However, Elder Mo said nothing. I\'m tired, he thought. Don\'t go.'],
        { 'Lin Feng': 'personnage', 'Elder Mo': 'personnage', 'Black Pine Village': 'lieu' }],
    fr: [['Hier, Marie de la Tour arriva à Montrouge. « Te voilà », dit M. Dupont.', 'C’était Marie. M. Dupont sourit. Alors Marie s’assit. Personne ne quittait Montrouge en Janvier.'],
        { 'Marie de la Tour': 'personnage', 'M. Dupont': 'personnage', Montrouge: 'lieu' }],
    ja: [['「おはよう」とアリスは笑った。', '田中さんが頷いた。アリスは窓を見て言った。', '「田中さん、先生は？」お母さんが聞いた。'], { アリス: 'personnage', 田中: 'personnage' }],
    zh: [['林风冷冷笑道：“你来了。”', '王大明说道：“走吧。”林风点头。王大明问道：“去哪？”'], { 林风: 'personnage', 王大明: 'personnage' }],
    ko: [['민수 씨는 웃었다.', '“어디 가세요?” 민수 씨가 물었다. 선생님은 말이 없었다.'], { 민수: 'personnage' }],
};
for (const [langue, [paragraphes, attendu]] of Object.entries(TEXTES)) {
    test(`les noms d'un texte, et rien d'autre : ${langue}`, () => assert.deepEqual(lus(langue, paragraphes), attendu));
}

test('un titre anglais, un groupe, un grade ne passent pas pour quelqu’un', () => {
    const l = lus('en', ['The Twin Saints Alliance sent an Assassin. A Tier 6 Ranger followed the Assassin.', 'Nobody trusts the Twin Saints Alliance, said the Assassin.']);
    assert.equal(l['Twin Saints Alliance'], 'autre');
    assert.equal(l.Assassin, 'autre');
    assert.ok(!('Tier' in l), 'un grade chiffré n’est pas un nom');
});

test('un nom court rejoint le nom entier, sauf quand deux personnes le portent', () => {
    const seul = reunir([chapitre(1, 'fr', ['« Oui », dit Orlane Vasseur. Puis Orlane sourit.', 'Elle vit Orlane Vasseur.'])]);
    assert.deepEqual(seul.map((x) => [x.nom, x.n, x.formes]), [['Orlane Vasseur', 3, ['Orlane']]]);
    const deux = reunir([chapitre(1, 'fr', ['« Oui », dit Orlane Vasseur. « Non », dit Bastien Vasseur.', 'On vit Orlane Vasseur, puis Bastien Vasseur.', 'La maison des Vasseur, dit Vasseur.'])]);
    assert.ok(deux.some((x) => x.nom === 'Vasseur'), 'on ne sait pas lequel des deux');
});

test('la première phrase et la dernière, chapitre par chapitre', () => {
    const [x] = reunir([
        chapitre(1, 'fr', ['La porte s’ouvrit. « Te voilà », dit M. Corvin en posant sa lampe. Il pleuvait.']),
        chapitre(2, 'fr', ['Rien ici.']),
        chapitre(7, 'fr', ['On revit M. Corvin au marché.', 'Alors M. Corvin mourut. La nuit vint.']),
    ]);
    assert.equal(x.affiche, 'M. Corvin');
    assert.equal(x.premier.titre, 'Chapitre 1');
    assert.equal(x.premier.premier[1], '« Te voilà », dit M. Corvin en posant sa lampe.');
    assert.equal(x.dernier.titre, 'Chapitre 7');
    assert.deepEqual([...x.dernier.dernier], [1, 'Alors M. Corvin mourut.']);
    assert.equal(x.chapitres.length, 2);
});

test('une longue phrase est coupée aux mots, autour du nom', () => {
    const long = 'les toits de la vieille ville luisaient sous la pluie et ' .repeat(8);
    const [x] = reunir([chapitre(1, 'fr', [`${long}soudain Mme Corvin parut, ${long}fin.`, 'On salua Mme Corvin.'])]);
    const phrase = x.premier.premier[1];
    assert.ok(phrase.length < 190 && phrase.includes('Mme Corvin') && phrase.startsWith('…') && phrase.endsWith('…'), phrase);
});

test('ce qu’on corrige l’emporte sur les règles', () => {
    const c = [chapitre(1, 'fr', ['« Oui », dit Orlane. « Non », dit Corvin.', 'On vit Orlane, puis Corvin, et la Dame Grise.', 'Il murmura : silence.'], ['silence'])];
    const noms = (corrections) => reunir(c, corrections).map((x) => x.nom);
    assert.ok(!noms({ Corvin: { cache: true } }).includes('Corvin'));
    const uni = reunir(c, { Corvin: { avec: 'Orlane' } });
    assert.deepEqual(uni.filter((x) => x.nom === 'Orlane').map((x) => [x.n, x.formes]), [[4, ['Corvin']]]);
    assert.ok(!uni.some((x) => x.nom === 'Corvin'));
    const x = reunir(c, { silence: { ajoute: true, type: 'personnage', note: 'le muet' } }).find((y) => y.nom === 'silence');
    assert.deepEqual([x.type, x.note], ['personnage', 'le muet']);
    // Réuni à un nom qui n'est pas encore apparu : il reste seul, sans rien casser.
    assert.ok(noms({ Corvin: { avec: 'Personne' } }).includes('Corvin'));
});

test('« Qui est-ce ? » reconnaît une forme courte, un accent, une élision', () => {
    const l = reunir([chapitre(1, 'fr', ['« Oui », dit Éléonore Vasseur. On vit Éléonore Vasseur.', '« Non », dit Arvel. Le comte d’Arvel sourit.'])]);
    for (const [dit, nom] of [['Éléonore Vasseur', 'Éléonore Vasseur'], ['eleonore vasseur', 'Éléonore Vasseur'], ['Vasseur,', 'Éléonore Vasseur'], ['d’Arvel', 'Arvel'], ['Arvel’s', 'Arvel']]) {
        assert.equal(trouver(l, dit)?.nom, nom, dit);
    }
    assert.equal(trouver(l, 'Personne'), null);
    assert.equal(trouver(l, '…'), null);
});
