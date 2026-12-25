// ============================================================
// test/unit/interface/musique-differee.test.js — ne pas bâtir un lecteur qu'on n'ouvre pas
// ------------------------------------------------------------
// `global.js` injecte `music.js` sur TOUTES les pages. Le module construisait
// alors son dock complet — 167 nœuds — et demandait sa feuille de style, puis
// masquait le tout quand le lecteur n'avait jamais été ouvert. Sur une page
// d'accueil qui en compte 1 049, c'est 14 % du DOM bâti pour rien, à chaque
// chargement, pour quelqu'un qui n'écoute pas de musique.
//
// Le report ne peut pas être inconditionnel : le lecteur porte la reprise
// entre les pages. Si de la musique joue, le dock doit revenir tout seul sur
// la page suivante. Ces tests tiennent les deux moitiés de cette règle, et le
// défaut qui s'est glissé entre elles.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SRC = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'music.js'), 'utf8');

/**
 * Charge `music.js` avec un état de lecteur donné, comme le ferait une page.
 * `etat` est ce que `localStorage` contient avant le chargement — c'est par là
 * que passe la mémoire d'une page à l'autre.
 */
async function charger(etat, page = 'accueil.html') {
    const dom = new JSDOM('<!doctype html><html><body></body></html>',
        { url: `http://localhost/${page}`, runScripts: 'outside-only' });
    const w = dom.window;
    w.MH = { err() {}, toast() {} };
    const joues = [];
    w.HTMLMediaElement.prototype.play = function () { joues.push(this.src); this.dispatchEvent(new w.Event('play')); return Promise.resolve(); };
    w.HTMLMediaElement.prototype.pause = function () { this.dispatchEvent(new w.Event('pause')); };
    if (etat) w.localStorage.setItem('inko_music_v2', JSON.stringify(etat));
    w.eval(SRC);
    // Sous jsdom, `document.readyState` vaut « loading » : le module attend
    // donc `DOMContentLoaded`, qui est asynchrone. Sans ce tour de boucle on
    // mesurerait AVANT l'initialisation, et le test dirait « rien n'est
    // bâti » quelle que soit la vérité.
    await new Promise(r => setTimeout(r, 0));
    return {
        w,
        joues,
        dock: () => w.document.getElementById('inko-music'),
        css: () => !!w.document.querySelector('link[href*="music.css"]'),
        etat: () => JSON.parse(w.localStorage.getItem('inko_music_v2') || '{}'),
        noeuds: () => w.document.getElementsByTagName('*').length,
    };
}

test('un lecteur jamais ouvert ne bâtit rien du tout', async () => {
    const m = await charger(null);
    assert.equal(m.dock(), null, 'aucun dock dans le DOM');
    assert.equal(m.css(), false, 'et aucune feuille de style demandée');
    assert.equal(typeof m.w.Music, 'object',
        'l’API publique existe quand même : c’est elle qui bâtira');
});

test('ouvrir le lecteur le bâtit, et l’état part en mémoire', async () => {
    const m = await charger(null);
    const avant = m.noeuds();
    m.w.Music.open();

    assert.ok(m.dock(), 'le dock existe après ouverture');
    assert.equal(m.css(), true, 'la feuille de style suit');
    assert.ok(m.noeuds() - avant > 50,
        'le dock représente un volume de DOM réel — c’est tout l’enjeu');
    assert.equal(m.etat().visible, true,
        'l’ouverture doit être ENREGISTRÉE, sinon elle ne survit pas à la page suivante');
});

test('un lecteur laissé ouvert revient de lui-même sur la page suivante', async () => {
    // C'est la moitié de la règle qu'un report trop zélé casserait : la
    // musique joue, on change de page, le dock doit être là sans qu'on
    // le redemande.
    const m = await charger({ visible: true, min: false, enPause: true, mode: null });
    assert.ok(m.dock(), 'le dock est bâti dès le chargement');
    assert.equal(m.dock().hidden, false, 'et il est visible');
});

test('un lecteur fermé ne bâtit rien sur la page suivante', async () => {
    const m = await charger({ visible: false, min: false, enPause: true, mode: null });
    assert.equal(m.dock(), null);
    assert.equal(m.css(), false);
});

test('une construction tardive laisse le dock dans l’état « fermé »', async () => {
    // Le défaut introduit en écrivant ce correctif, vu en naviguant :
    // un dock construit tard naissait affiché :
    // `toggle()` ne reconnaissait alors pas « fermé », exposait le panneau sans
    // jamais poser `S.visible`, et le lecteur disparaît au changement de page.
    //
    // On éprouve la conséquence, pas la ligne : `toggle()` sur un lecteur
    // jamais ouvert doit l'ouvrir POUR DE BON.
    const m = await charger(null);
    m.w.Music.toggle();

    assert.equal(m.etat().visible, true,
        'basculer depuis l’état vierge doit enregistrer l’ouverture');
    assert.equal(m.dock().hidden, false,
        'et montrer le dock, pas seulement déplier le panneau');
});

test('fermer après une construction tardive laisse une trace cohérente', async () => {
    const m = await charger(null);
    m.w.Music.open();
    m.w.Music.close();
    assert.equal(m.etat().visible, false);
    assert.equal(m.dock().hidden, true);
});

test('une musique mise en pause se relance depuis la page suivante', async () => {
    const m = await charger({ visible: true, enPause: true, mode: 'radio', label: 'Pluie',
        sub: 'Station · Ambiance nature', radio: { name: 'Pluie', stationId: 'rain', url_resolved: 'https://exemple.test/pluie' } });
    const d = m.dock();
    assert.equal(d.querySelector('#im-t').textContent, 'Pluie', 'la barre dit ce qui attend');
    assert.equal(d.querySelector('#im-art').dataset.signe, '雨', 'avec le signe de sa station');
    let joue = '';
    m.w.HTMLMediaElement.prototype.play = function () { joue = this.src; return Promise.resolve(); };
    d.querySelector('#im-pp').click();
    assert.equal(joue, 'https://exemple.test/pluie', 'le flux est rechargé, rien ne l’était encore');
});

test('« Suivant » passe à la station d’après, en flux direct', async () => {
    const m = await charger(null);
    const joues = [];
    m.w.HTMLMediaElement.prototype.play = function () { joues.push(this.src); return Promise.resolve(); };
    m.w.HTMLMediaElement.prototype.pause = function () {};
    m.w.Music.playStationId('lofi');
    m.dock().querySelector('#im-next').click();
    assert.equal(m.dock().querySelector('#im-t').textContent, 'Anime & J-pop');
    m.dock().querySelector('#im-prev').click();
    assert.equal(m.dock().querySelector('#im-t').textContent, 'Lofi Hip-Hop');
    assert.equal(joues.length, 3);
});

test('l’arrêt automatique se choisit d’un appui et s’annule du même', async () => {
    const m = await charger(null);
    m.w.Music.open();
    const d = m.dock(), b = d.querySelector('[data-arret="30"]'), reste = d.querySelector('#im-reste');
    b.click();
    assert.equal(b.getAttribute('aria-pressed'), 'true');
    assert.equal(reste.hidden, false);
    assert.equal(reste.textContent, 'Arrêt dans 30 min');
    b.click();
    assert.equal(b.getAttribute('aria-pressed'), 'false');
    assert.equal(reste.hidden, true);
});

// LEC-22 : une station choisie pour une série (ambiance.js) suit la lecture.
const LOFI = { mode: 'radio', visible: true, min: true, label: 'Lofi', radio: { stationId: 'lofi', name: 'Lofi', url_resolved: 'https://exemple.test/lofi' } };
const titre = (m) => m.dock()?.querySelector('#im-t').textContent;

test('la station d’une série démarre en pastille, et s’arrête à la série suivante', async () => {
    const m = await charger(null, 'lecture.html');
    m.w.Music.ambiance('jazz');
    assert.equal(titre(m), 'Jazz Café');
    assert.ok(m.dock().classList.contains('min'));
    m.w.Music.ambiance('');
    assert.equal(m.dock().hidden, true);
});

test('elle cède à ce qu’on écoute déjà, sauf si on vient de la choisir', async () => {
    const m = await charger(LOFI, 'lecture.html');
    m.w.Music.ambiance('jazz');
    assert.equal(titre(m), 'Lofi');
    m.w.Music.ambiance('');
    assert.equal(m.dock().hidden, false, 'sa musique à lui ne s’arrête pas');
    m.w.Music.ambiance('jazz', true);
    assert.equal(titre(m), 'Jazz Café');
});

test('mise en pause, elle ne repart pas au chapitre suivant ; hors des lecteurs, elle ne revient pas', async () => {
    const pause = await charger({ ...LOFI, lecture: true, enPause: true }, 'chapitre.html');
    pause.w.Music.ambiance('lofi');
    assert.deepEqual(pause.joues, []);
    const ailleurs = await charger({ ...LOFI, lecture: true });
    assert.equal(ailleurs.dock(), null);
    assert.deepEqual(ailleurs.joues, []);
});
