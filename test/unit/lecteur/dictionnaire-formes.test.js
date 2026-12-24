// LEC-17 : d'un mot écrit à sa forme du dictionnaire, et lecture du format de Yomitan.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');
const { yomitan, JAPONAIS, KANJI } = require('../../helpers/yomitan');
const F = loadScripts(['dictionnaire-formes.js']).MHFormes;
const egal = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m);

// Un petit dictionnaire : le mot et sa conjugaison.
const DICO = { 食べる: 'v1', 行く: 'v5', 勉強: 'vs', 高い: 'adj', 飲む: 'v5', 来る: 'vk', 読む: 'v5', 書く: 'v5', 見る: 'v1', 話す: 'v5', 待つ: 'v5', 買う: 'v5', 死ぬ: 'v5', 泳ぐ: 'v5', だめ: '' };
const sens = (mot) => F.japonais(mot).filter((f) => f.mot in DICO && (!f.types || f.types.includes(DICO[f.mot]))).map((f) => [f.mot, F.direSens(f.sens).join(' · ')]);

test('japonais : chaque conjugaison mène à un seul mot, et dit ce qu’elle voulait dire', () => {
    for (const [mot, attendu] of Object.entries({
        食べませんでした: ['食べる', 'poli · négatif · passé'], 食べたかった: ['食べる', 'envie de · passé'], 行ってしまった: ['行く', 'fini · passé'], 勉強しています: ['勉強', 'en train de · poli'],
        高くなかった: ['高い', 'négatif · passé'], 飲まれた: ['飲む', 'passif · passé'], 来なかった: ['来る', 'négatif · passé'], 読んで: ['読む', 'forme en -te'], 泳いだ: ['泳ぐ', 'passé'],
        書かせられた: ['書く', 'faire faire · passif ou pouvoir · passé'], 話せない: ['話す', 'pouvoir · négatif'], 待とう: ['待つ', 'volonté'], 買ったら: ['買う', 'passé · si'], 死ね: ['死ぬ', 'ordre'], 見ちゃった: ['見る', 'fini · passé'], ダメ: ['だめ', ''],
    })) egal(sens(mot), [attendu], mot);
    assert.ok(F.japonais('られられられられられられ').length < 400);
});

test('coréen : le nom sans sa particule, le verbe en -다', () => {
    const premier = (mot, dico) => F.coreen(mot).map((p) => p.map((f) => f.mot).filter((m) => dico.includes(m))).find((l) => l.length);
    egal(premier('학교에서', ['학교']), ['학교']);
    egal(premier('먹었어요', ['먹다', '먹']), ['먹다', '먹']);
    egal(premier('공부했어요', ['공부', '공부하다']), ['공부하다']);
    egal(premier('배워요', ['배우다', '바다']), ['배우다']);
    egal(premier('갔다', ['가다']), ['가다']);
});

test('le mot touché : ses bornes, avec ou sans espaces', () => {
    egal(F.morceau('Le vent, dit-il', 4, 'fr'), [{ debut: 3, fin: 7 }]);
    egal(F.morceau('Le vent', 2, 'fr'), []);
    egal(F.morceau('학교에서 공부', 2, 'ko'), [{ debut: 0, fin: 4 }]);
    // Touché dans sa terminaison, un verbe se cherche depuis son premier caractère, sans passer la ponctuation.
    const l = F.morceau('。そして食べませんでした。', 6, 'ja').map((d) => d.debut);
    assert.ok(l.includes(4) && Math.min(...l) >= 4, l);
    assert.strictEqual(F.langueDe('吾輩は猫', 'fr'), 'ja');
    assert.strictEqual(F.langueDe('我是猫', 'fr'), 'zh');
    assert.strictEqual(F.langueDe('猫', 'ja'), 'ja');
    assert.strictEqual(F.langueDe('Bonjour', 'fr'), 'fr');
});

test('une archive Yomitan : mots, lectures, sens en texte seul', async () => {
    const JSZip = require('../../../web/assets/vendor/jszip.min.js');
    const w = loadScripts([], {});
    Object.assign(w, { TextEncoder, Blob });
    w.eval(require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'dictionnaire-yomitan.js'), 'utf8'));
    const Y = w.MHYomitan, zip = await JSZip.loadAsync(yomitan({ mots: JAPONAIS, kanji: KANJI, langue: 'ja' }));
    assert.ok(Y.estYomitan(zip));
    const d = await Y.lire(zip, { cle: (m) => m });
    egal([d.nom, d.langue, d.mots], ['Petit JMdict', 'ja', 8]);
    const texte = await d.donnees.text(), octets = Buffer.from(texte);
    const article = (cle) => d.entrees.filter((e) => e[0] === cle).map(([, a, n]) => JSON.parse(octets.subarray(a, a + n).toString()));
    egal(article('がっこう').map((a) => a.m), ['学校']);
    // Le contenu structuré devient du texte ; images et furigana n'y sont pas.
    assert.strictEqual(article('学校')[0].t, 'school 校\n• place of learning');
    assert.strictEqual(article('行く')[0].r, 'v5');
    egal([article('校')[0].l, article('校')[0].t], ['コウ・キョウ', 'exam, school']);
    // L'ancien format, sans liste de sens.
    egal(Y.terme(['猫', 'ねこ', 'n', '', 1, 'cat', 'kitty'], 1), { m: '猫', l: 'ねこ', r: '', s: 1, t: 'cat, kitty' });
    assert.strictEqual(Y.terme(['猫', '', '', '', 0, [{ type: 'image', path: 'a.png' }]], 3), null);
});
