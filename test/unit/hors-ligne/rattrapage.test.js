'use strict';
// FON-05 : « annulable 7 jours » ne l'était que tant que le message restait à
// l'écran. Ici, l'écran qui tient la promesse, sur un vrai DOM.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'rattrapage.js'), 'utf8');

const LOT = { lot: 'L1', supprimeLe: '2026-12-01T10:00:00Z', nombre: 5, apercu: ['Naruto', '<b>Bleach</b>', 'Vinland', 'Gantz'], mangaIds: [] };
const MIG = { id: 7, manga_id: 'a', id_apres: 'b', source_avant: 'weebcentral', source_apres: 'mangadex', created_at: '2026-12-10T10:00:00Z' };

function monter({ corbeille, annulables, annuler }) {
    const w = new JSDOM('<body></body>', { url: 'http://localhost/', runScripts: 'outside-only' }).window;
    const appels = [], dits = [];
    w.MH = { esc: (s) => String(s).replace(/</g, '&lt;'), sourceName: (s) => s.toUpperCase(), date: (d) => String(d).slice(0, 10), toast: (t) => dits.push(t),
        // La fenêtre commune (DS-04) a son propre test : ici, un voile simple.
        fenetre: (html) => { const veil = w.document.createElement('div'); veil.innerHTML = String(html); w.document.body.appendChild(veil); return { veil, boite: veil.firstElementChild, fermer: () => veil.remove() }; } };
    w.API = {
        me: { corbeille, restaurerCorbeille: async (c) => { appels.push(c); return { restaures: 5 }; } },
        migrate: { annulables, annuler: annuler || (async (id) => { appels.push(id); }) },
    };
    w.eval(SRC);
    return { w, appels, dits, corps: () => w.document.querySelector('[data-corps]') };
}
const tour = () => new Promise((r) => setTimeout(r, 10));

test('un lot et un changement de source se lisent, et s’annulent', async () => {
    const m = monter({ corbeille: async () => ({ dureeJours: 30, lots: [LOT] }), annulables: async () => ({ migrations: [MIG] }) });
    await m.w.MH.rattrapage.ouvrir([{ mangaId: 'b', title: 'One Piece' }]);
    const t = m.corps().textContent;
    assert.match(t, /Naruto, <b>Bleach<\/b>, Vinland et 2 autres/);
    assert.equal(m.corps().querySelectorAll('.rattr-titre b').length, 0, 'un titre n’injecte pas de HTML');
    assert.match(t, /5 séries retirées · 2026-12-01/);
    assert.match(t, /One Piece/);
    assert.match(t, /WEEBCENTRAL → MANGADEX/);
    m.corps().querySelector('[data-lot]').click();
    m.corps().querySelector('[data-migration]').click();
    await tour();
    assert.equal(m.appels[0].lot, 'L1');
    assert.equal(m.appels[1], '7');
    assert.match(m.dits[0], /5 séries de retour/);
});

test('sans PC, la corbeille s’affiche même si les changements de source sont hors d’atteinte', async () => {
    const m = monter({ corbeille: async () => ({ dureeJours: 30, lots: [{ ...LOT, nombre: 1, apercu: ['Naruto'] }] }), annulables: async () => { throw new Error('hub'); } });
    await m.w.MH.rattrapage.ouvrir([]);
    assert.match(m.corps().textContent, /1 série retirée/);
});

test('rien à annuler, ou liste indisponible : c’est dit', async () => {
    const vide = monter({ corbeille: async () => ({ lots: [] }), annulables: async () => ({ migrations: [] }) });
    await vide.w.MH.rattrapage.ouvrir();
    assert.match(vide.corps().textContent, /Rien à annuler/);
    const panne = monter({ corbeille: async () => { throw new Error('Serveur injoignable'); }, annulables: async () => null });
    await panne.w.MH.rattrapage.ouvrir();
    assert.match(panne.corps().textContent, /Serveur injoignable/);
});

test('une annulation refusée rend le bouton et dit pourquoi', async () => {
    const m = monter({ corbeille: async () => ({ lots: [] }), annulables: async () => ({ migrations: [MIG] }), annuler: async () => { throw new Error('Trop tard'); } });
    await m.w.MH.rattrapage.ouvrir();
    const b = m.corps().querySelector('[data-migration]');
    b.click();
    await tour();
    assert.equal(b.disabled, false);
    assert.equal(m.dits[0], 'Trop tard');
});
