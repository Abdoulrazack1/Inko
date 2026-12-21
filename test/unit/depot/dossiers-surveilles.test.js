'use strict';
// FMT-02 : la carte « Dossiers surveillés » de Paramètres.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const RACINE = path.join(__dirname, '..', '..', '..');
const SRC = fs.readFileSync(path.join(RACINE, 'web', 'assets', 'js', 'dossiers-surveilles.js'), 'utf8');
const G = fs.readFileSync(path.join(RACINE, 'web', 'assets', 'js', 'global.js'), 'utf8');
const bloc = (de, a) => G.slice(G.indexOf(de), G.indexOf('\n', G.indexOf(a)));
const OUTILS = bloc('    const ESC_MAP = {', '    const esc = s =>') + bloc('    class HtmlSur {', '    const brut = (s) =>');

const DOSSIER = { id: 3, chemin: '/home/moi/<BD>', fichiers: 12, nonLus: 2, erreur: null, dernierPassage: '2026-12-17T08:00:00Z' };

async function monter({ role = 'admin', dossiers = [DOSSIER], ajout } = {}) {
    const w = new JSDOM(`<div id="dossiersCard" hidden><div id="dossiersListe"></div>
        <form id="dossiersAjout"><input id="dossiersChemin"><button type="submit">Suivre ce dossier</button></form><p id="dossiersErreur" hidden></p></div>`,
    { url: 'http://localhost/', runScripts: 'outside-only' }).window;
    const appels = [], toasts = [];
    w.eval(`window.MH = (function () {${OUTILS}\nreturn { html, brut, esc };})();`);
    Object.assign(w.MH, { date: () => '17 déc.', toast: (m) => toasts.push(m), confirm: async () => true });
    w.API = {
        user: { role },
        dossiers: {
            liste: async () => ({ dossiers }),
            ajouter: async (c) => { appels.push(['ajouter', c]); if (ajout) throw ajout; dossiers = [...dossiers, { ...DOSSIER, id: 4, chemin: c, fichiers: 1, nonLus: 0 }]; return { dossier: dossiers[dossiers.length - 1] }; },
            analyser: async (id) => { appels.push(['analyser', id]); return { bilan: { ajoutes: 2, modifies: 0, retires: 1 } }; },
            retirer: async (id) => { appels.push(['retirer', id]); dossiers = []; return { ok: true }; },
        },
    };
    w.eval(SRC);
    await w.MH.dossiersSurveilles.monter();
    return { w, appels, toasts, $: (s) => w.document.querySelector(s) };
}
const tour = () => new Promise((r) => setTimeout(r, 10));

test('réservée à l’administrateur ; le chemin est échappé, l’état est lisible', async () => {
    assert.equal((await monter({ role: 'user' })).$('#dossiersCard').hidden, true);
    const p = await monter();
    assert.equal(p.$('#dossiersCard').hidden, false);
    assert.equal(p.$('code').textContent, '/home/moi/<BD>');
    assert.match(p.$('.set-row-desc').textContent, /12 fichiers · 2 CBR, CB7 ou CBT non suivis · relu 17 déc\./);
});

test('ajouter, relire, retirer', async () => {
    const p = await monter({ dossiers: [] });
    assert.match(p.$('#dossiersListe').textContent, /Aucun dossier/);
    p.$('#dossiersChemin').value = '/srv/BD';
    p.$('#dossiersAjout').dispatchEvent(new p.w.Event('submit', { cancelable: true }));
    await tour();
    assert.deepEqual(p.appels[0], ['ajouter', '/srv/BD']);
    assert.equal(p.toasts[0], 'Dossier suivi : 1 fichier');
    p.$('[data-analyser]').click();
    await tour();
    assert.equal(p.toasts[1], '2 ajouts, 1 retrait');
    p.$('[data-retirer]').click();
    await tour();
    assert.deepEqual(p.appels.at(-1), ['retirer', '4']);
});

test('un chemin refusé : le message du hub s’affiche sous le champ', async () => {
    const p = await monter({ ajout: Object.assign(new Error('x'), { data: { error: 'Ce dossier n’existe pas sur le hub.' } }) });
    p.$('#dossiersChemin').value = '/nulle/part';
    p.$('#dossiersAjout').dispatchEvent(new p.w.Event('submit', { cancelable: true }));
    await tour();
    assert.equal(p.$('#dossiersErreur').hidden, false);
    assert.equal(p.$('#dossiersErreur').textContent, 'Ce dossier n’existe pas sur le hub.');
});
