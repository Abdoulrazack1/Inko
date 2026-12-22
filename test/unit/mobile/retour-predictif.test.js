// UXD-16 : la page dit à Android qui prendra le retour, et suit le doigt.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const RACINE = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8');
const pause = (ms = 5) => new Promise((r) => setTimeout(r, ms));

function ouvrir(t, page, { surcouches = 0, telechargements = 0 } = {}) {
    const dom = new JSDOM('<!doctype html><main id="main"></main><div class="mh-feuille">x</div>', { url: 'https://localhost/' + page, runScripts: 'outside-only' });
    const w = /** @type {any} */ (dom.window);
    t.after(() => w.close());
    const etats = [], App = [];
    let ouvertes = surcouches;
    w.matchMedia = () => ({ matches: false });
    w.Element.prototype.getClientRects = () => [1];
    w.MH = { retour: { taille: () => ouvertes } };
    w.Downloads = { _active: new Map(Array.from({ length: telechargements }, (_, i) => [i, { state: 'running' }])) };
    w.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
        App: { addListener() {}, toggleBackButtonHandler: async (o) => { App.push(o.enabled); }, exitApp: async () => {} },
        InkoRetour: { etat: async (o) => { etats.push(o.pris); } },
    } };
    w.eval(lire('web', 'assets', 'js', 'natif.js'));
    return { w, etats, App, surcouches: (n) => { ouvertes = n; w.dispatchEvent(new w.CustomEvent('inko:surcouches')); } };
}

test('à la racine, Android garde le geste ; une feuille ouverte le reprend', async (t) => {
    const p = ouvrir(t, 'accueil.html');
    await pause();
    assert.deepEqual(p.etats, [false]);
    assert.deepEqual(p.App, [false], 'le rappel de Capacitor se tait aussi, sinon rien ne s’anime');
    p.surcouches(1); await pause();
    p.surcouches(1); await pause();
    p.surcouches(0); await pause();
    assert.deepEqual(p.etats, [false, true, false], 'on n’annonce que les changements');
});

test('un téléchargement en cours : la page garde le retour, pour prévenir', async (t) => {
    const p = ouvrir(t, 'accueil.html', { telechargements: 1 });
    await pause();
    assert.deepEqual(p.etats, [true]);
});

test('la feuille descend avec le doigt et remonte si on renonce ; sans feuille, c’est l’écran', async (t) => {
    const p = ouvrir(t, 'serie.html', { surcouches: 1 });
    await pause();
    const N = p.w.INKO_NATIF, f = p.w.document.querySelector('.mh-feuille'), main = p.w.document.getElementById('main');
    N.gesteSuivi(0.5, false);
    assert.equal(f.style.transform, 'translateY(21%)');
    N.gesteAnnule();
    assert.equal(f.style.transform, '');
    p.surcouches(0);
    N.gesteSuivi(1, true);
    assert.equal(main.style.transform, 'translateX(-24px) scale(0.94)');
});

test('côté Android : le geste est demandé, et le greffon enregistré', () => {
    assert.match(lire('android', 'app', 'src', 'main', 'AndroidManifest.xml'), /android:enableOnBackInvokedCallback="true"/);
    assert.match(lire('android', 'app', 'src', 'main', 'java', 'app', 'inko', 'mobile', 'MainActivity.java'), /registerPlugin\(RetourPlugin\.class\)/);
});
