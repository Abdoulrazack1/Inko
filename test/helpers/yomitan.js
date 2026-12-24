// Un petit dictionnaire au format de Yomitan, écrit pour les essais (LEC-17).
'use strict';
const { fabriquerZip } = require('../../server/test/helpers/zip');

/** @param {{ titre?: string, langue?: string, mots?: any[], kanji?: any[] }} o */
function yomitan({ titre = 'Petit JMdict', langue, mots = [], kanji = [] } = {}) {
    const index = { title: titre, format: 3, revision: 'essai', ...(langue ? { sourceLanguage: langue } : {}) };
    return fabriquerZip([
        ['index.json', Buffer.from(JSON.stringify(index))],
        ['term_bank_1.json', Buffer.from(JSON.stringify(mots.slice(0, 2)))],
        ['term_bank_2.json', Buffer.from(JSON.stringify(mots.slice(2)))],
        ...(kanji.length ? [['kanji_bank_1.json', Buffer.from(JSON.stringify(kanji))]] : []),
    ]);
}

// [écriture, lecture, étiquettes, conjugaison, score, sens, série, étiquettes]
const JAPONAIS = [
    ['食べる', 'たべる', 'v1 vt', 'v1', 100, ['to eat'], 1, ''],
    ['食べる', 'たべる', 'v1 vt', 'v1', 99, ['to live on', 'to subsist on'], 1, ''],
    ['食べ物', 'たべもの', 'n', '', 50, ['food'], 2, ''],
    ['学校', 'がっこう', 'n', '', 80, [{ type: 'structured-content', content: [{ tag: 'div', content: ['school ', { tag: 'ruby', content: ['校', { tag: 'rt', content: 'こう' }] }] }, { tag: 'ul', content: [{ tag: 'li', content: 'place of learning' }] }, { tag: 'img', path: 'x.png' }] }], 3, ''],
    ['行く', 'いく', 'v5k-s', 'v5k-s', 90, ['to go'], 4, ''],
    ['勉強', 'べんきょう', 'n vs', 'vs', 70, ['study'], 5, ''],
    ['昨日', 'きのう', 'n', '', 60, ['yesterday'], 6, ''],
];
const KANJI = [['校', 'コウ キョウ', '', 'jouyou', ['exam', 'school'], {}]];

module.exports = { yomitan, JAPONAIS, KANJI };
