// SEC-03 — MH.poserStyle : feuille construite, sinon <style>, sinon règles une à une.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'theme.js'), 'utf8');
const CSS = '/* note { */ .a{color:red} @media (min-width: 1px){ .b{color:blue} .c{color:green} } .d{width:min(1px,2px)}';

// theme.js pose lui-même une feuille au chargement (bascule sans transition) :
// les attentes ne portent que sur celle du test.
const ancien = (w) => { w.CSSStyleSheet = class { constructor() { throw new TypeError('Illegal constructor'); } }; };

function monter(avant = () => {}) {
    const w = new JSDOM('<!doctype html><head><style id="base">.z{color:black}</style></head><body></body>', { runScripts: 'outside-only' }).window;
    avant(w);
    w.Storage = { getPref: () => null, setPref() {} };
    w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
    w.eval(SRC);
    return w;
}

test('feuille construite quand le navigateur sait faire : aucune balise <style>', () => {
    const w = monter((x) => {
        x.CSSStyleSheet = class { replaceSync(t) { this.texte = t; } };
        Object.defineProperty(x.document, 'adoptedStyleSheets', { value: [], writable: true });
    });
    w.MH.poserStyle('x', CSS);
    w.MH.poserStyle('x', CSS);
    const posees = [...w.document.adoptedStyleSheets].filter((f) => f.texte === CSS);
    assert.equal(posees.length, 1, 'posée une seule fois');
    assert.equal(w.document.querySelectorAll('style').length, 1);
});

test('navigateur ancien : une balise <style>, comme avant', () => {
    const w = monter(ancien);
    w.MH.poserStyle('x', CSS);
    assert.equal(w.document.getElementById('x').textContent, CSS);
});

test('balise refusée par la CSP : les règles rejoignent une feuille déjà chargée', () => {
    const w = monter(ancien);
    Object.defineProperty(w.HTMLStyleElement.prototype, 'sheet', { get() { return null; } });
    const regles = [];
    const cible = { cssRules: [1], insertRule(r) { regles.push(r); } };
    Object.defineProperty(w.document, 'styleSheets', { value: [cible] });
    w.MH.poserStyle('x', CSS);
    assert.deepStrictEqual(regles, ['.a{color:red}', '@media (min-width: 1px){ .b{color:blue} .c{color:green} }', '.d{width:min(1px,2px)}']);
});
