'use strict';
// PER-12 : la mesure elle-même demande un émulateur (android-emulateur.yml).
// Ici, ce qu'elle en conclut : un contenu jamais apparu n'est pas « 0 ms ».
const test = require('node:test');
const assert = require('node:assert/strict');
const { depassements, PAGES } = require('../../../scripts/mobile/mesure-webview');

const tenu = () => Object.fromEntries(PAGES.map(p => [p.page, { contenu: p.budget.contenu, blocage: p.budget.blocage }]));

test('un budget tenu ne dit rien ; un dépassement dit la page, la grandeur et l’écart', () => {
    assert.deepEqual(depassements(tenu()), []);
    const r = tenu();
    r['bibliotheque.html'].blocage += 1;
    assert.equal(depassements(r).length, 1);
    assert.match(depassements(r)[0], /^bibliotheque\.html : blocage \d+ ms \(budget \d+\)$/);
});

test('une page absente ou jamais remplie échoue', () => {
    const r = tenu();
    r['chapitre.html'].contenu = null;
    assert.match(depassements(r)[0], /jamais apparu/);
    assert.equal(depassements({}).length, PAGES.length);
});

test('l’apparition des cartes n’écrit que du style : GSAP n’en relit aucun par carte', () => {
    // Le gel mesuré sur Android 8 venait de `gsap.set` appelé pour chacune des
    // 400 cartes. On compte les appels, sur le vrai module.
    const { JSDOM } = require('jsdom');
    const w = new JSDOM('<main>' + '<a class="lib2-card"></a>'.repeat(400) + '</main>', { url: 'http://localhost/', runScripts: 'outside-only' }).window;
    let appels = 0; const vues = [];
    w.matchMedia = () => ({ matches: false });
    w.IntersectionObserver = function (f) { this.observe = (c) => vues.push(c); this.unobserve = () => {}; w.__voir = (l) => f(l.map((target) => ({ target, isIntersecting: true })), this); };
    const compter = () => { appels++; };
    w.gsap = { set: compter, to: compter, fromTo: compter, registerPlugin() {} };
    w.eval(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'motion.js'), 'utf8'));
    if (w.document.readyState === 'loading') w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
    assert.equal(vues.length, 400);
    assert.ok(appels <= 2, appels + ' appels pour 400 cartes');
    w.__voir(vues.slice(0, 6));
    assert.ok(appels <= 3, 'un seul appel pour toutes les cartes qui apparaissent');
});
