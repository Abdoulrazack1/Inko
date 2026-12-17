'use strict';
// ROM-08 : publicités et notes des sources retirées du texte des romans.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'nettoyage-texte.js'), 'utf8');

function charger(prefs = {}) {
    const w = new JSDOM('<div id="t"></div>', { url: 'http://localhost/', runScripts: 'outside-only' }).window;
    const envois = [];
    w.Storage = { getPref: (k) => prefs[k], setPref: (k, v) => { prefs[k] = v; } };
    w.API = { isLoggedIn: () => true, me: { saveSettings: async (d) => { envois.push(d); } } };
    w.eval(SRC);
    const N = w.MH.nettoyage;
    const texte = (html, regles = { connus: true }) => {
        const el = w.document.getElementById('t');
        el.innerHTML = html;
        const r = N.appliquer(el, regles);
        return { reste: [...el.querySelectorAll('p')].map((p) => p.textContent), brut: el.innerHTML, retires: r.retires };
    };
    return { w, N, texte, prefs, envois };
}

test('les lignes de publicité connues partent, le récit reste', () => {
    const { texte } = charger();
    const r = texte(`<p>Il ouvrit la porte.</p>
        <p>Read the latest chapters at novelbin.com</p>
        <p>Translator: Lune</p>
        <p>Please support the translator on Patreon!</p>
        <p>This chapter is updated by freewebnovel</p>
        <p>${'Elle parla longtemps de ses dons sur Patreon et de la façon dont on soutient un traducteur, puis se tut. '.repeat(4)}</p>
        <p>Traduit par : Équipe X</p>`);
    assert.equal(r.reste.length, 2);
    assert.equal(r.reste[0], 'Il ouvrit la porte.');
    assert.match(r.reste[1], /^Elle parla longtemps/, 'un long paragraphe du récit n’est jamais emporté par un motif connu');
    assert.equal(r.retires.length, 5);
    assert.ok(r.retires.every((x) => x.regle === 'connu'));
});

test('motifs connus désactivés : rien ne part sans règle à soi', () => {
    const { texte } = charger();
    assert.equal(texte('<p>Translator: Lune</p>', { connus: false }).reste.length, 1);
});

test('règles à soi : texte sans casse ni accents, expression régulière, lignes séparées de <br>', () => {
    const { texte } = charger();
    const r = texte('<p>Chapitre 12 — relecture ÉQUIPE Soleil</p><p>Le récit continue.</p><p>[NdT : voir tome 2]</p><div>Ligne un<br>Rejoignez notre serveur<br>Ligne trois</div>',
        { connus: false, serie: ['equipe soleil', '/^\\[NdT/'], source: ['rejoignez notre serveur'] });
    assert.deepEqual(r.reste, ['Le récit continue.']);
    assert.match(r.brut, /Ligne un<br>Ligne trois/);
    assert.deepEqual([...r.retires.map((x) => x.regle)], ['equipe soleil', '/^\\[NdT/', 'rejoignez notre serveur']);
});

test('une règle trop courte, trop longue ou invalide ne vaut rien', () => {
    const { N } = charger();
    assert.equal(N.compiler('ab'), null);
    assert.equal(N.compiler('x'.repeat(201)), null);
    assert.equal(N.compiler('/(/'), null);
    assert.equal(typeof N.compiler('/^Note/'), 'function');
});

test('règles par source et par série, enregistrées et synchronisées', () => {
    const { N, prefs, envois } = charger();
    assert.equal(N.ajouter('novelbin', 'm1', '  Rejoignez   notre Discord  '), true);
    assert.equal(N.ajouter('novelbin', 'm1', 'Note du site', 'source'), true);
    assert.equal(N.ajouter('novelbin', 'm1', 'ab'), false);
    assert.deepEqual(JSON.parse(JSON.stringify(N.reglesPour('novelbin', 'm1'))), { connus: true, source: ['Note du site'], serie: ['Rejoignez notre Discord'] });
    assert.deepEqual(JSON.parse(JSON.stringify(N.reglesPour('novelbin', 'm2'))).serie, [], 'une autre série n’hérite pas');
    assert.equal(typeof prefs.nettoyageRomans, 'string');
    assert.equal(envois.length, 2);
    assert.equal(envois[1].nettoyageRomans, prefs.nettoyageRomans);
});
