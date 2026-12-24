// ROM-16 : la traduction d'un chapitre, côté page. Les parcours sont dans
// test/e2e/traduction-roman.spec.js, le moteur dans server/test/moteurs.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('../../helpers/dom');

const page = (html = '') => loadScripts(['traduction.js', 'voix.js'], { html: `<body>${html}</body>`, url: 'http://localhost/lecture.html' });

test('un paragraphe trop long se coupe entre deux phrases, sans perdre un mot', () => {
    const { couper } = page().MHTraduction;
    assert.equal(couper('Court.').length, 1);
    const long = Array.from({ length: 300 }, (_, i) => `Phrase numéro ${i} du paragraphe.`).join(' ');
    const l = [...couper(long)];
    assert.ok(l.length > 1);
    assert.ok(l.every((m) => m.length <= 2000 && m.endsWith('.')), 'coupé au milieu d’une phrase');
    assert.equal(l.join(' '), long);
    // Du japonais, sans espace ; puis un bloc sans aucune ponctuation.
    const ja = '風が吹いた。'.repeat(500), nu = 'あ'.repeat(4500);
    assert.equal([...couper(ja)].join(''), ja);
    assert.equal([...couper(nu)].join(''), nu);
    assert.ok([...couper(ja), ...couper(nu)].every((m) => m.length <= 2000));
});

test('la voix lit l’original, ou la traduction quand elle est seule à l’écran', () => {
    const w = page('<div id="z"><p class="nv-orig">One.</p><p class="nv-trad">Un.</p><p>Two.</p></div>');
    const z = w.document.getElementById('z'), textes = () => [...w.MHVoix.textes(z)];
    assert.deepEqual(textes(), ['One.', 'Two.']);
    // Pas encore traduit, « Two. » se lit quand même.
    z.classList.add('trad-seule');
    assert.deepEqual(textes(), ['Un.', 'Two.']);
    // Le chapitre suivant d'un livre importé se relève hors de la page, dans un fragment.
    const f = w.document.createDocumentFragment();
    f.append(z.cloneNode(true));
    assert.deepEqual([...w.MHVoix.textes(f)], ['One.', 'Two.']);
});
