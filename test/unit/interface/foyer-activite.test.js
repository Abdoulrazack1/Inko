// SOC-06 : « Dans le foyer » sur l'accueil.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

test('la date se dit simplement', () => {
    const F = loadScripts(['foyer-activite.js']).MHFoyerActivite;
    const now = Date.parse('2026-12-20T12:00:00Z');
    assert.strictEqual(F.quand('2026-12-20T08:00:00Z', now), 'aujourd’hui');
    assert.strictEqual(F.quand('2026-12-19T08:00:00Z', now), 'hier');
    assert.strictEqual(F.quand('2026-12-15T08:00:00Z', now), 'il y a 5 jours');
    assert.strictEqual(F.quand('n’importe quoi', now), 'aujourd’hui');
    assert.strictEqual(F.phrase({ membre: 'Alex', action: 'termine' }), 'Alex a terminé');
    assert.strictEqual(F.phrase({ membre: 'Alex', action: 'commence' }), 'Alex a commencé');
});

test('le bloc reste caché sans activité, et échappe ce que le hub renvoie', async () => {
    const html = '<!doctype html><html><body><section id="shelfFoyer" hidden><ul id="shelfFoyerListe"></ul></section></body></html>';
    const w = loadScripts([], { html });
    w.MH.html = (s, ...v) => ({ toString: () => s.reduce((a, x, i) => a + x + (i < v.length ? String(v[i]).replace(/</g, '&lt;') : ''), '') });
    let reponse = { actif: true, lignes: [] };
    w.API = { isLoggedIn: () => true, me: { activiteFoyer: async () => reponse } };
    w.eval(require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'foyer-activite.js'), 'utf8'));
    const F = w.MHFoyerActivite;
    await F.charger();
    assert.strictEqual(w.document.getElementById('shelfFoyer').hidden, true);
    reponse = { actif: true, lignes: [{ membre: 'Alex', action: 'termine', titre: '<b>Berserk</b>', mangaId: 'b 1', source: 'mangadex', le: new Date().toISOString() }] };
    await F.charger();
    assert.strictEqual(w.document.getElementById('shelfFoyer').hidden, false);
    const a = w.document.querySelector('#shelfFoyerListe a');
    assert.strictEqual(a.getAttribute('href'), 'serie.html?id=b%201&source=mangadex');
    assert.match(a.textContent, /Alex a terminé\s+« <b>Berserk<\/b> »\s+aujourd’hui/);
    assert.strictEqual(w.document.querySelector('#shelfFoyerListe b'), null);
});
