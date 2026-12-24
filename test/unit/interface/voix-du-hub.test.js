// ROM-15 : la voix du hub, côté page. L'écoute entière est dans
// test/e2e/voix-du-hub.spec.js, le moteur dans server/test/moteurs.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('../../helpers/dom');

const w = loadScripts(['voix-hub.js', 'voix.js'], { html: '<body></body>', url: 'http://localhost/lecture.html' });
const dites = (t) => [...w.MHVoixHub.phrases(t)].map((p) => t.slice(p.debut, p.fin));

test('un paragraphe se dit phrase par phrase, sans rien perdre', () => {
    const longue = (n) => `Phrase ${n}, assez longue pour se dire seule, avec sa virgule et son souffle au milieu du chemin.`;
    assert.deepEqual(dites(`${longue(1)} ${longue(2)}`), [longue(1) + ' ', longue(2)]);
    // Les courtes se rejoignent ; un guillemet reste avec sa phrase.
    assert.equal(dites('« Oui. » Il sourit. Elle aussi.').length, 1);
    for (const t of [
        '« Oui. » Il sourit. ' + 'Une phrase sans fin, '.repeat(60) + 'puis le silence. Et la suite…',
        'mot '.repeat(400), 'あ'.repeat(900), '風が吹いた。'.repeat(90), 'Sans point final', '   ', '',
    ]) {
        const l = dites(t);
        assert.equal(l.join('').trim(), t.trim());
        assert.ok(l.every((p) => p.length <= 560 && p.trim()), t.slice(0, 20));
    }
});

test('la phrase dite se montre d’un bloc, à travers les italiques ; sans fin, c’est le mot', () => {
    const d = w.document.createElement('p');
    d.innerHTML = 'Il <em>marchait vite</em> sous la pluie. Puis rien.';
    const { plageDuMot } = w.MHVoix._;
    assert.equal(plageDuMot(d, 3).toString(), 'marchait');
    assert.equal(plageDuMot(d, 0, 32).toString(), 'Il marchait vite sous la pluie. ');
    assert.equal(plageDuMot(d, 32, 42).toString(), 'Puis rien.');
});
