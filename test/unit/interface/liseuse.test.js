// INT-06 : ce que devient un chapitre avant de partir vers une liseuse.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

const w = loadScripts([]);
w.API = { sources: {} };   // ses demandes au hub vivent dans ce fichier
w.eval(require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'liseuse.js'), 'utf8'));
const L = w.MH.liseuse._internes;
const simple = (x) => JSON.parse(JSON.stringify(x));

test('une bande se coupe sur une ligne unie, jamais plus haut que la page, sans rien perdre', () => {
    const unies = new Set([950, 1700]);
    const t = simple(L.tranches(3000, 1000, (y) => unies.has(y)));
    assert.deepStrictEqual(t, [{ y: 0, h: 950 }, { y: 950, h: 750 }, { y: 1700, h: 1000 }, { y: 2700, h: 300 }]);
    // Aucune ligne unie : on coupe à la hauteur de la page.
    assert.deepStrictEqual(simple(L.tranches(2500, 1000, () => false)).map((x) => x.h), [1000, 1000, 500]);
    // Un reste minuscule ne fait pas une page à lui seul.
    assert.deepStrictEqual(simple(L.tranches(1100, 1000, () => false)), [{ y: 0, h: 1100 }]);
});

test('une série trop lourde part en plusieurs courriels, dans l’ordre', () => {
    const p = (n) => ({ jpeg: { size: n * 1000 - 1024 }, n });
    assert.deepStrictEqual(simple(L.volumes([p(4), p(5), p(3), p(9), p(20), p(1)], 10000)).map((v) => v.map((x) => x.n)), [[4, 5], [3], [9], [20], [1]]);
});

test('le texte d’un chapitre : du XHTML sobre, rien d’exécutable', () => {
    assert.strictEqual(L.enXhtml('Un.\n\nDeux < trois & quatre'), '<p>Un.</p>\n<p>Deux &lt; trois &amp; quatre</p>');
    assert.strictEqual(L.enXhtml('<div>Seul<br>coupé</div><p onclick="x()">Du <b class="a">gras</b><script>alert(1)</script></p><img src=x onerror=alert(1)>'),
        '<p>Seul<br/>coupé</p><p>Du <b>gras</b></p>');
});
