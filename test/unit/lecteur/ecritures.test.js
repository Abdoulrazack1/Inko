// A11-06 : reconnaître l'écriture d'un roman sur son texte, compter ses mots.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const g = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'ecritures.js'), 'utf8'), g);
const E = g.window.MH.ecriture;

test('le texte dit son écriture, pas la source', () => {
    const cas = {
        japonais: '吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。',
        chinois: '黛玉听了，便知是贾母之外孙女，忙起身相迎。',
        coreen: '홍길동은 아버지를 아버지라 부르지 못하고 형을 형이라 부르지 못하였다.',
        arabe: 'كان يا ما كان في قديم الزمان ملك عظيم الشأن.',
        hebreu: 'בראשית ברא אלהים את השמים ואת הארץ.',
        '': 'Il était une fois un roi. Le mot 猫 veut dire chat, et 愛 amour.',
    };
    for (const [ecriture, texte] of Object.entries(cas)) assert.equal(E.reconnaitre(texte), ecriture, texte);
    assert.equal(E.reconnaitre(''), '');
    assert.equal(E.reconnaitre('123 … !'), '');
    // Des noms latins dans un texte japonais ne le changent pas.
    assert.equal(E.reconnaitre('田中さんはMicrosoftで働いている。明日はTokyoへ行く。'), 'japonais');
});

test('la langue annoncée est gardée quand elle va avec l’écriture', () => {
    assert.equal(E.langue('chinois', 'zh-TW'), 'zh-TW');
    assert.equal(E.langue('arabe', 'fa'), 'fa');
    assert.equal(E.langue('japonais', 'fr'), 'ja');
    assert.equal(E.langue('', 'en'), 'en');
    assert.equal(E.langue('', undefined), '');
});

test('le nombre de mots d’un texte sans espaces reste juste', () => {
    assert.equal(E.mots('Il était une fois un roi.'), 6);
    assert.equal(E.mots('猫'.repeat(500)), 200);
    assert.equal(E.mots('猫。犬、Inko 鳥'), Math.round(3 / 2.5) + 1);
    assert.equal(E.mots('  '), 0);
});
