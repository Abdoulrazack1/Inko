// ============================================================
// test/unit/lecteur/tts-livre-audio.test.js — FEA-11 : la lecture audio des romans
// fait ce qu'un livre audio fait — vitesse, minuterie, reprise au mot près.
// ------------------------------------------------------------
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'lecture.js'), 'utf8');
const i = SRC.indexOf('    const VITESSES = ['), j = SRC.indexOf('    const TTS = (function', i);
assert.ok(i > 0 && j > i, 'bloc des aides TTS repérable');
const aides = (prefs = {}) => new Function('window',
    SRC.slice(i, j) + 'return { VITESSES, MINUTERIES, debutDuMot, suivante, vitesseVoix, libelleVitesse, noterReprise };')(
    { Storage: { getPref: (k) => prefs[k] } });

test('la reprise repart du début du mot, pas du milieu', () => {
    const { debutDuMot } = aides();
    const t = 'Il marchait sous la pluie.';
    assert.strictEqual(debutDuMot(t, 0), 0);
    assert.strictEqual(debutDuMot(t, 5), 3, 'au milieu de « marchait »');
    assert.strictEqual(debutDuMot(t, 3), 3, 'pile au début du mot');
    assert.strictEqual(debutDuMot(t, 12), 12, 'juste après un blanc : le mot suivant');
    assert.strictEqual(debutDuMot(t, 999), 20, 'au-delà du texte : le dernier mot');
});

test('vitesse : une valeur connue, sinon 1× ; le cycle des réglages', () => {
    assert.strictEqual(aides().vitesseVoix(), 1);
    assert.strictEqual(aides({ tts_vitesse: '1.5' }).vitesseVoix(), 1.5);
    assert.strictEqual(aides({ tts_vitesse: '7' }).vitesseVoix(), 1, 'une valeur trafiquée retombe à 1×');
    const { VITESSES, MINUTERIES, suivante, libelleVitesse } = aides();
    assert.deepStrictEqual(VITESSES, [0.75, 1, 1.25, 1.5, 2]);
    assert.strictEqual(suivante(VITESSES, 2), 0.75, 'après 2×, on revient au plus lent');
    assert.strictEqual(suivante(MINUTERIES, 0), 10);
    assert.strictEqual(suivante(MINUTERIES, 45), 0, 'après 45 min : plus de minuterie');
    assert.strictEqual(libelleVitesse(1.25), '1,25×');
});

test('reprises : une par chapitre, oubliée en fin de chapitre, les plus récentes gardées', () => {
    const { noterReprise } = aides();
    let m = noterReprise({}, 'c1', { idx: 4, position: 120 }, 1);
    m = noterReprise(m, 'c2', { idx: 1, position: 0 }, 2);
    assert.deepStrictEqual(m.c1, { idx: 4, position: 120, t: 1 });
    m = noterReprise(m, 'c1', null, 3);
    assert.ok(!('c1' in m), 'chapitre fini : rien à reprendre');
    assert.ok('c2' in m, 'les autres chapitres ne bougent pas');
    let n = {};
    for (let k = 0; k < 40; k++) n = noterReprise(n, 'x' + k, { idx: 0, position: 0 }, k);
    assert.strictEqual(Object.keys(n).length, 30);
    assert.ok('x39' in n && !('x0' in n), 'on garde les plus récentes');
    assert.deepStrictEqual(noterReprise('corrompu', 'c', null, 0), {}, 'un stockage abîmé ne casse rien');
});

test('branchements : vitesse appliquée, position suivie, barre, minuterie', () => {
    assert.match(SRC, /u\.rate = vitesseVoix\(\);/);
    assert.match(SRC, /u\.onboundary = \(ev\) => \{ if \(Number\.isFinite\(ev\.charIndex\)\) position = base \+ ev\.charIndex; \};/);
    assert.match(SRC, /if \(playing && u === courante\) speakFrom\(idx \+ 1\)/, 'un énoncé annulé (changement de vitesse) ne fait pas sauter un paragraphe');
    assert.match(SRC, /b\.id = 'ttsBar';/);
    assert.match(SRC, /document\.getElementById\('ttsBar'\)\?\.remove\(\);/, 'la barre disparaît à l’arrêt');
    assert.match(SRC, /window\.addEventListener\('pagehide', enPartant\);/);
    const css = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'css', 'lecture.css'), 'utf8');
    assert.match(css, /\.tts-bar \{[^}]*position: fixed/);
});
