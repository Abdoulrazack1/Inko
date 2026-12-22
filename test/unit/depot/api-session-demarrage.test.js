// ============================================================
// api.js — une requête partie avant la session automatique
// ------------------------------------------------------------
// Au chargement, une page (ou un geste rapide) peut appeler l'API avant que
// `API.ready` ait ouvert la session : la réponse est « Non authentifié ».
// La requête doit être rejouée une fois la session ouverte, et une seule fois.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..', '..');

function chargerAPI({ sessionOuverte }) {
    const dom = new JSDOM('<!doctype html><html><body></body></html>',
        { url: 'http://localhost:8088/accueil.html', runScripts: 'outside-only' });
    const win = dom.window;
    const appels = [];
    let session = false;
    let ouvrir;
    const ouverture = new Promise((r) => { ouvrir = r; });
    win.fetch = async (url, opts = {}) => {
        const chemin = String(url).replace(/^https?:\/\/[^/]+/, '');
        appels.push(chemin);
        const json = (status, charge) => ({
            ok: status < 400, status, headers: { get: () => 'application/json' },
            json: () => Promise.resolve(charge),
        });
        if (chemin === '/api/auth/local') {
            await ouverture;
            if (!sessionOuverte) return json(503, { error: 'Base indisponible' });
            session = true;
            return json(200, { user: { id: 1, username: 'moi' } });
        }
        if (!session) return json(401, { error: 'Non authentifié' });
        return json(200, { ok: true, chemin });
    };
    win.eval(fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'api.js'), 'utf8'));
    return { API: win.API, appels, ouvrir };
}

test('un 401 reçu avant la session est rejoué une fois la session ouverte', async () => {
    const { API, appels, ouvrir } = chargerAPI({ sessionOuverte: true });
    const p = API.me.addFavorite('m1', { source: 'mangadex', title: 'T' });
    await new Promise((r) => setTimeout(r, 20));
    ouvrir();
    const r = await p;
    assert.strictEqual(r.ok, true);
    assert.strictEqual(appels.filter((c) => c === '/api/me/favorites').length, 2);
});

test('sans session possible, l’erreur remonte telle quelle, sans boucle', async () => {
    const { API, appels, ouvrir } = chargerAPI({ sessionOuverte: false });
    const p = API.me.addFavorite('m1', { source: 'mangadex', title: 'T' });
    await new Promise((r) => setTimeout(r, 20));
    ouvrir();
    await assert.rejects(p, /Non authentifié/);
    assert.strictEqual(appels.filter((c) => c === '/api/me/favorites').length, 1);
});

test('les réglages partent un par un, dans l’ordre', async () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>',
        { url: 'http://localhost:8088/accueil.html', runScripts: 'outside-only' });
    const win = dom.window;
    const ordre = [];
    win.fetch = async (url, opts = {}) => {
        const chemin = String(url).replace(/^https?:\/\/[^/]+/, '');
        if (chemin === '/api/me/settings' && opts.method === 'PUT') {
            const v = JSON.parse(opts.body).densite;
            ordre.push('début ' + v);
            await new Promise((r) => setTimeout(r, v === 'compact' ? 40 : 1));
            ordre.push('fin ' + v);
        }
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: () => Promise.resolve({ ok: true, user: { id: 1 } }) };
    };
    win.eval(fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'api.js'), 'utf8'));
    await Promise.all([win.API.me.saveSettings({ densite: 'compact' }), win.API.me.saveSettings({ densite: null })]);
    assert.deepStrictEqual(ordre, ['début compact', 'fin compact', 'début null', 'fin null']);
});
