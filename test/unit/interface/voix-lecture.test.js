// ROM-06 : la voix retenue par langue, et ce qu'on prend quand elle a disparu.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { extraire } = require('../../helpers/extraire');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'lecture.js'), 'utf8');
const ligne = SRC.match(/^ {4}const langueCourte = .*$/m)[0];
const { choisirVoix, parLangue, langueCourte } = new Function(ligne + extraire(SRC, '    function choisirVoix(voices, lang, preferee) {')
    + extraire(SRC, '    function parLangue(pref, lang) {') + 'return { choisirVoix, parLangue, langueCourte };')();

const V = [
    { voiceURI: 'fr-a', name: 'Amélie', lang: 'fr-FR' },
    { voiceURI: 'fr-b', name: 'Thomas', lang: 'fr-CA', default: true },
    { voiceURI: 'en-a', name: 'Daniel', lang: 'en-GB' },
    { voiceURI: 'en-b', name: 'Samantha', lang: 'en_US' },
];

test('langueCourte', () => {
    assert.strictEqual(langueCourte('fr-FR'), 'fr');
    assert.strictEqual(langueCourte('en_US'), 'en');
    assert.strictEqual(langueCourte(''), 'fr');
});

test('choisirVoix : la préférée si elle existe et parle la langue', () => {
    assert.strictEqual(choisirVoix(V, 'fr', 'fr-a').name, 'Amélie');
    assert.strictEqual(choisirVoix(V, 'en', 'en-b').name, 'Samantha');
    // Une voix anglaise retenue ne lit pas un livre français.
    assert.strictEqual(choisirVoix(V, 'fr', 'en-b').name, 'Thomas');
});

test('choisirVoix : sinon celle par défaut de la langue, puis la première, puis le français', () => {
    assert.strictEqual(choisirVoix(V, 'fr', 'disparue').name, 'Thomas');
    assert.strictEqual(choisirVoix(V, 'en-US', null).name, 'Daniel');
    assert.strictEqual(choisirVoix(V, 'ja', null).name, 'Amélie');
    assert.strictEqual(choisirVoix([], 'fr', null), null);
});

test('parLangue : une préférence rangée par langue, rien sinon', () => {
    assert.strictEqual(parLangue({ fr: 'fr-a', en: 'en-b' }, 'en-GB'), 'en-b');
    assert.strictEqual(parLangue({ fr: 'fr-a' }, 'en'), undefined);
    assert.strictEqual(parLangue('fr-a', 'fr'), undefined);
    assert.strictEqual(parLangue(null, 'fr'), undefined);
});
