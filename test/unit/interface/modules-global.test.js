// ARC-01 — les modules sortis de global.js, chargés seulement quand on s'en sert.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadGlobal } = require('../../helpers/dom');

const JS = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js');
const attendre = (ms = 20) => new Promise((r) => setTimeout(r, ms));
/** Attend que la page soit dans l'état voulu : un délai fixe échoue sur une machine lente. */
async function jusqua(pret, limite = 5000) {
    const fin = Date.now() + limite;
    while (!pret() && Date.now() < fin) await attendre(5);
}

/** jsdom ne charge pas les <script src> : on les exécute à sa place, et on les compte. */
function suivre(win, { echoue = () => false } = {}) {
    const demandes = [];
    const poser = win.document.head.appendChild.bind(win.document.head);
    win.document.head.appendChild = (el) => {
        if (el.tagName !== 'SCRIPT') return poser(el);
        const src = el.getAttribute('src');
        demandes.push(src);
        setTimeout(() => {
            if (echoue(src)) return el.onerror?.();
            win.eval(fs.readFileSync(path.join(JS, path.basename(src)), 'utf8'));
            el.onload?.();
        }, 1);
        return el;
    };
    return demandes;
}

test('dans un navigateur ordinaire, rien n’est demandé à GitHub ni au module de mise à jour', async () => {
    const win = loadGlobal({ api: { health: () => Promise.resolve({ ok: true }) } });
    const demandes = suivre(win);
    const r = await win.MH.appUpdates.check();
    assert.deepStrictEqual({ ...r }, { current: null, latest: null, hasUpdate: false, echec: null });
    assert.deepStrictEqual(demandes.filter((s) => /mise-a-jour/.test(s)), []);
});

test('dans l’application installée, la vérification charge le module puis répond', async () => {
    let version = null;
    const win = loadGlobal({ api: { health: () => Promise.resolve(version ? { ok: true, version } : { ok: true }) } });
    await attendre();
    version = '2.9.0';
    const demandes = suivre(win);
    win.fetch = async () => ({ ok: true, status: 200, json: async () => ({ tag_name: 'v2.10.0', body: '- Du neuf' }) });
    const r = await win.MH.appUpdates.check({ forcer: true });
    assert.equal(r.hasUpdate, true);
    assert.equal(r.latest, '2.10.0');
    assert.deepStrictEqual([...r.notes], ['Du neuf']);
    await win.MH.appUpdates.check();
    assert.equal(demandes.filter((s) => /mise-a-jour/.test(s)).length, 1, 'un seul chargement');
});

test('versions d’essai : proposées seulement si on les demande, et l’essai le plus récent (PLT-08)', async () => {
    const win = loadGlobal({ api: { health: () => Promise.resolve({ ok: true, version: '2.9.0' }) } });
    suivre(win);
    const vues = [];
    win.fetch = async (u) => {
        vues.push(String(u));
        const fini = { tag_name: 'v2.9.0', body: '' };
        return { ok: true, status: 200, json: async () => (/latest$/.test(u) ? fini
            : [fini, { tag_name: 'apk-latest' }, { tag_name: 'v2.10.0-essai.1' }, { tag_name: 'v2.10.0-essai.2', body: '- Essai' }, { tag_name: 'v3.0.0', draft: true }]) };
    };
    let r = await win.MH.appUpdates.check({ forcer: true });
    assert.equal(r.hasUpdate, false);
    assert.match(vues[0], /releases\/latest$/);
    win.MH.appUpdates.essais(true);
    r = await win.MH.appUpdates.check();   // le relevé d'avant ne sert plus
    assert.deepStrictEqual([r.latest, r.hasUpdate, r.essai], ['2.10.0-essai.2', true, true]);
    assert.ok(win.MH.appUpdates.comparer('2.10.0', r.latest) > 0, 'la version finie remplace son essai');
    win.MH.appUpdates.essais(false);
    assert.equal((await win.MH.appUpdates.check()).latest, '2.9.0');
});

test('palette : deux appuis rapprochés ne chargent et n’ouvrent qu’une fenêtre', async () => {
    const win = loadGlobal();
    const demandes = suivre(win);
    await Promise.all([win.MH.openCommandPalette(), win.MH.openCommandPalette()]);
    assert.equal(demandes.filter((s) => /palette/.test(s)).length, 1);
    assert.equal(win.document.querySelectorAll('#cmdPalette').length, 1);
    assert.ok(win.document.querySelectorAll('.cmd-row').length > 10);
});

test('l’aide « ? » s’ouvre, puis se referme au second appui', async () => {
    const win = loadGlobal();
    suivre(win);
    await win.MH.executerRaccourci('aide');
    await jusqua(() => win.document.getElementById('mhShortcuts'));
    assert.match(win.document.getElementById('mhShortcuts').textContent, /Raccourcis clavier/);
    await win.MH.executerRaccourci('aide');
    await jusqua(() => !win.document.getElementById('mhShortcuts'));
    assert.equal(win.document.getElementById('mhShortcuts'), null);
});

test('un chargement raté est dit, et le suivant réessaie', async () => {
    const win = loadGlobal();
    let panne = true;
    const demandes = suivre(win, { echoue: () => panne });
    await win.MH.openCommandPalette();
    assert.match(win.document.body.textContent, /Palette indisponible/);
    panne = false;
    await win.MH.openCommandPalette();
    assert.equal(demandes.filter((s) => /palette/.test(s)).length, 2);
    assert.ok(win.document.getElementById('cmdPalette'));
});

test('revenir à la version précédente : la question d’abord, puis la demande au serveur', async () => {
    const win = loadGlobal({ api: { health: () => Promise.resolve({ ok: true }) } });
    suivre(win);
    const appels = [];
    win.fetch = async (url, o = {}) => {
        appels.push((o.method || 'GET') + ' ' + url + (o.body ? ' ' + o.body : ''));
        return { ok: true, json: async () => (/precedente$/.test(url) ? { version: '2.8.2' } : { ok: true }) };
    };
    let reponse = false, question = null;
    win.MH.confirm = async (q, o) => { question = o; return reponse; };
    assert.equal(await win.MH.appUpdates.revenir(), false);
    assert.match(question.title, /2\.8\.2/);
    assert.equal(appels.length, 1, 'refusée : rien n’est installé');
    reponse = true;
    assert.equal(await win.MH.appUpdates.revenir(), true);
    assert.equal(appels.at(-1), 'POST /api/app/update {"precedente":true}');
});

test('revenir : un refus du serveur est affiché, pas avalé', async () => {
    const win = loadGlobal({ api: { health: () => Promise.resolve({ ok: true }) } });
    suivre(win);
    win.fetch = async () => ({ ok: false, json: async () => ({ error: 'GitHub ne répond pas' }) });
    assert.equal(await win.MH.appUpdates.revenir(), false);
    assert.match(win.document.body.textContent, /GitHub ne répond pas/);
});
