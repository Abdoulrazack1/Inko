// BIB-01 : la grille qui ne pose que ce qui se voit. jsdom ne met rien en page :
// les hauteurs sont estimées, on vérifie le découpage, les cales et les éléments gardés.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('../../helpers/dom');

function grille(n) {
    const { window: w } = loadScripts(['grille-fenetre.js'], { html: '<div id="g" style="display:grid;grid-template-columns:100px 100px 100px"></div>' });
    const g = w.document.getElementById('g');
    Object.defineProperty(g, 'clientWidth', { value: 300 });
    let choisie = -1;
    const o = { rendre: (e) => (e.titre ? `<h2 class="t">${e.titre}</h2>` : `<a class="c${e.i === choisie ? ' choisie' : ''}" href="#" data-i="${e.i}">${e.i}</a>`),
        pleine: (e) => !!e.titre, largeur: (e) => e.l };
    const f = w.MH.grilleFenetre(g, o);
    return { w, g, f, choisir: (i) => { choisie = i; }, liste: Array.from({ length: n }, (_, i) => ({ i, l: 40 + (i % 3) * 20 })), poses: () => [...g.querySelectorAll('[data-i]')].map((x) => +x.dataset.i) };
}

test('10 000 éléments : quelques rangées, et une cale pour le reste', () => {
    const { g, f, liste, poses } = grille(10000);
    f.poser(liste);
    assert.ok(poses().length < 40, `${poses().length} éléments posés`);
    assert.equal(poses()[0], 0);
    assert.equal(poses().length % 3, 0, 'des rangées entières');
    assert.equal(g.querySelectorAll('.gf-cale').length, 1);
    assert.ok(parseFloat(g.querySelector('.gf-cale').style.height) > 900000);
    f.quitter();
    assert.equal(g.children.length, 0);
    assert.equal(g.classList.contains('gf'), false);
});

test('aller à un élément lointain le pose, avec une cale de chaque côté', () => {
    const { g, f, liste, poses } = grille(10000);
    f.poser(liste);
    const el = f.allerA(7000);
    assert.equal(el.dataset.i, '7000');
    assert.ok(poses().includes(7000));
    assert.equal(f.allerA(10000), null);
    assert.ok(g.lastElementChild.classList.contains('gf-cale'));
});

test('reposer la même liste ne refait que ce qui a changé', () => {
    const { g, f, liste, choisir } = grille(500);
    f.poser(liste);
    const avant = [...g.querySelectorAll('[data-i]')];
    choisir(2);
    f.poser(liste, { memes: true });
    const apres = [...g.querySelectorAll('[data-i]')];
    assert.deepEqual(apres.map((x) => x.dataset.i), avant.map((x) => x.dataset.i), 'l’ordre est tenu');
    assert.deepEqual(apres.filter((x, i) => x !== avant[i]).map((x) => x.dataset.i), ['2']);
    assert.ok(apres[2].classList.contains('choisie'));
    // Une classe posée à la main sur une carte ne survit pas à son vrai état.
    apres[5].classList.add('choisie');
    f.poser(liste, { memes: true });
    assert.equal(g.querySelector('[data-i="5"]').className, 'c');
});

test('un titre de section ouvre une rangée, l’en-tête reste devant', () => {
    const { g, f, liste, poses } = grille(400);
    f.poser([{ titre: 'A' }, liste[0], { titre: 'B' }, ...liste.slice(1)], { entete: '<div class="tete"></div>' });
    assert.ok(g.firstElementChild.classList.contains('tete'));
    assert.deepEqual([...g.children].slice(1, 6).map((x) => x.textContent), ['A', '0', 'B', '1', '2']);
    assert.equal((poses().length - 1) % 3, 0);
});

test('des largeurs inégales remplissent chaque rangée, seulement quand on le demande', () => {
    const { f, liste, poses } = grille(400);
    f.poser(liste);
    const egales = poses().length;
    f.poser(liste, { inegales: true });          // 40 + 60 + 80 + 40 + 60 = 280 dans 300 px
    assert.ok(poses().length > egales, `${poses().length} contre ${egales}`);
});
