// CPT-09 : dans l'application Android, quitter Inko verrouille tout de suite.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '../../../web/assets/js/verrou.js'), 'utf8');

function telephone({ delai = 0, code = true } = {}) {
    const boite = (o = {}) => { const m = new Map(Object.entries(o)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
    const html = new Set(), ecoutes = {}, apercus = [];
    let etat = null, maintenant = 1e12;
    const document = {
        readyState: 'loading', visibilityState: 'visible',
        documentElement: { setAttribute: (n) => html.add(n), removeAttribute: (n) => html.delete(n) },
        addEventListener: (n, f) => { (ecoutes[n] ||= []).push(f); },
    };
    const contexte = {
        document, console, setTimeout,
        Date: { now: () => maintenant },
        localStorage: boite(code ? { inko_verrou: JSON.stringify({ hash: 'x', delai }) } : {}),
        sessionStorage: boite({ inko_verrou_ok: '1' }),
        Capacitor: { Plugins: {
            InkoEmpreinte: { masquerApercu: (o) => { apercus.push(o.masque); return Promise.resolve(); } },
            App: { addListener: (n, f) => { if (n === 'appStateChange') etat = f; } },
        } },
    };
    contexte.window = contexte;
    vm.runInNewContext(SOURCE, contexte);
    return {
        html, apercus, verrou: contexte.MH.verrou,
        attendre: (ms) => { maintenant += ms; },
        toucher: (type) => ecoutes.click.forEach((f) => f({ target: { closest: () => (type === 'file' ? {} : null) } })),
        quitter: () => { document.visibilityState = 'hidden'; ecoutes.visibilitychange.forEach((f) => f()); etat({ isActive: false }); },
    };
}

test('« Dès qu’on la quitte » : une seconde d’absence suffit, et la page est déjà masquée', () => {
    const t = telephone();
    t.quitter(); t.attendre(1000);
    assert.ok(t.html.has('data-verrou'));
    assert.equal(t.verrou.doitVerrouiller(), true);
});

test('avec un délai, il est respecté', () => {
    const t = telephone({ delai: 1 });
    t.quitter(); t.attendre(59000);
    assert.ok(!t.html.has('data-verrou'));
    assert.equal(t.verrou.doitVerrouiller(), false);
    t.attendre(2000);
    assert.equal(t.verrou.doitVerrouiller(), true);
});

test('choisir un fichier n’est pas quitter l’application', () => {
    const t = telephone();
    t.toucher('file'); t.attendre(300); t.quitter(); t.attendre(3000);
    assert.equal(t.verrou.doitVerrouiller(), false);
});

test('l’aperçu des applications récentes n’est masqué qu’avec un code', () => {
    assert.deepEqual(telephone().apercus, [true]);
    const sans = telephone({ code: false });
    assert.deepEqual(sans.apercus, [false]);
    sans.quitter();
    assert.ok(!sans.html.has('data-verrou'));
});
