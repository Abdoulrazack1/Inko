// ============================================================
// test/unit/interface/fenetre.test.js — une seule fenêtre modale (DS-04)
// ------------------------------------------------------------
// Onze fenêtres refaisaient chacune voile, piège, Échap et fermeture, et
// chacune en oubliait un morceau : `MH.confirm` et l'appairage n'avaient pas
// de nom, « Ajouter à une liste » et « Nouvelle liste » n'étaient pas des
// dialogues du tout. Elles passent toutes par `MH.fenetre`.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { extraire } = require('../../helpers/extraire');

const JS = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js');
const lire = (f) => fs.readFileSync(path.join(JS, f), 'utf8');
const GLOBAL = lire('global.js');

function monter(corps = '') {
    const dom = new JSDOM(`<!doctype html><body><button id="ouvrir">O</button><a id="derriere" href="#">page</a>${corps}</body>`,
        { pretendToBeVisual: true, runScripts: 'outside-only' });
    const w = dom.window;
    Object.defineProperty(w.HTMLElement.prototype, 'offsetParent', { get() { return w.document.body; } });
    w.MH = {};
    const pieger = extraire(GLOBAL, 'window.MH.piegerFocus = function', { corps: true });
    const fenetre = extraire(GLOBAL, 'window.MH.fenetre = function', { corps: true });
    w.eval(`let numeroFenetre = 0;\n${pieger};\n${fenetre};`);
    w.document.getElementById('ouvrir').focus();
    return w;
}
const touche = (w, key, shiftKey = false) => {
    const e = new w.KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
    w.document.dispatchEvent(e);
    return e.defaultPrevented;
};

test('nom, focus, Tab retenu, Échap, et le focus revient', async () => {
    const w = monter();
    const raisons = [];
    const { veil, boite } = w.MH.fenetre(`<div class="mh-modal-title">Supprimer la liste ?</div>
        <button id="a">Annuler</button><button id="b">Supprimer</button>`, { surFermeture: (r) => raisons.push(r) });
    assert.equal(boite.getAttribute('role'), 'dialog');
    assert.equal(boite.getAttribute('aria-modal'), 'true');
    const nom = w.document.getElementById(boite.getAttribute('aria-labelledby'));
    assert.equal(nom && nom.textContent, 'Supprimer la liste ?', 'le dialogue porte le nom de son titre');
    assert.equal(w.document.activeElement.id, 'a', 'le focus entre');
    w.document.getElementById('b').focus();
    assert.equal(touche(w, 'Tab'), true, 'Tab ne sort pas');
    assert.equal(w.document.activeElement.id, 'a');
    touche(w, 'Escape');
    assert.deepEqual(raisons, ['echap']);
    assert.equal(w.document.activeElement.id, 'ouvrir', 'le focus revient à l’ouvrant');
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(veil.isConnected, false, 'le voile part');
    w.document.getElementById('derriere').focus();
    assert.equal(touche(w, 'Tab'), false, 'le clavier est rendu à la page');
});

test('le fond ferme, sauf quand on le refuse ; une seule fermeture', () => {
    const w = monter();
    let n = 0;
    const a = w.MH.fenetre('<button>x</button>', { titre: 'Choix', surFermeture: () => n++ });
    assert.equal(a.boite.getAttribute('aria-label'), 'Choix', 'sans titre visible, le nom donné');
    a.veil.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    a.fermer();
    assert.equal(n, 1);
    const b = w.MH.fenetre('<button>x</button>', { titre: 'Fiche', fermerSurFond: false, surFermeture: () => n++ });
    b.veil.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    assert.equal(n, 1, 'une fiche à moitié remplie ne se perd pas sur un clic à côté');
    b.fermer();
});

test('le nom suit le titre quand le contenu change', async () => {
    const w = monter();
    const { boite } = w.MH.fenetre('', { titre: 'Migrer vers une autre source' });
    assert.equal(boite.getAttribute('aria-label'), 'Migrer vers une autre source');
    boite.innerHTML = '<div class="mh-modal-title">Migration effectuée</div><button>OK</button>';
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(boite.hasAttribute('aria-label'), false);
    assert.equal(w.document.getElementById(boite.getAttribute('aria-labelledby')).textContent, 'Migration effectuée');
});

test('un dialogue écrit dans la page se rouvre', () => {
    const w = monter('<div class="list-modal" id="m" role="dialog" hidden><span data-titre>Nouvelle liste</span><input id="nom"></div>');
    const m = w.document.getElementById('m');
    const un = w.MH.fenetre(m, { voile: 'list-modal-backdrop' });
    assert.equal(un.veil.className, 'list-modal-backdrop');
    assert.equal(m.hidden, false);
    assert.equal(w.document.activeElement.id, 'nom');
    un.fermer();
    const deux = w.MH.fenetre(m, { voile: 'list-modal-backdrop' });
    assert.equal(deux.boite, m);
    assert.ok(m.isConnected);
    deux.fermer();
});

test('aucune autre fenêtre ne fabrique son propre voile', () => {
    const fautes = fs.readdirSync(JS).filter((f) => f.endsWith('.js') && f !== 'global.js')
        .filter((f) => /className\s*=\s*['"](mh-modal-veil|list-modal-backdrop)['"]/.test(lire(f)));
    assert.deepEqual(fautes, [], 'un voile fait à la main oublie un morceau : passer par MH.fenetre');
    const html = fs.readdirSync(path.join(JS, '..', '..')).filter((f) => f.endsWith('.html'));
    for (const f of html) {
        const s = fs.readFileSync(path.join(JS, '..', '..', f), 'utf8');
        // La boîte écrite dans la page est reprise par MH.fenetre (collections.js).
        if (/class="list-modal-backdrop"/.test(s)) assert.match(lire(f.replace('.html', '.js')), /MH\.fenetre\(/, f);
    }
});
