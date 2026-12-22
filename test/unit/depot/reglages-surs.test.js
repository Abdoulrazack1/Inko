// ============================================================
// api.js — un réglage changé ne se perd pas (FIA-01)
// ------------------------------------------------------------
// Changer un réglage puis quitter la page aussitôt : l'envoi n'aboutissait
// pas toujours, et la page suivante relisait l'ancien choix sur le hub.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'api.js'), 'utf8');
const CLE = 'inko_reglages_attente';

async function page({ hub, garde = {}, put = 200 }) {
    const win = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost:8088/accueil.html', runScripts: 'outside-only' }).window;
    for (const [k, v] of Object.entries(garde)) win.localStorage.setItem(k, v);
    const envois = [], etat = { put, retardGet: null };
    const json = (status, charge) => ({ ok: status < 400, status, headers: { get: () => 'application/json' }, json: () => Promise.resolve(charge) });
    win.fetch = async (url, opts = {}) => {
        const chemin = String(url).replace(/^https?:\/\/[^/]+/, '');
        if (chemin === '/api/auth/local') return json(200, { user: { id: 1, username: 'moi' } });
        if (chemin !== '/api/me/settings') return json(200, {});
        if (opts.method === 'PUT') {
            const d = JSON.parse(opts.body);
            envois.push(d);
            if (etat.put === 'jamais') return new Promise(() => { /* page quittée avant la réponse */ });
            if (etat.put >= 400) return json(etat.put, { error: 'non' });
            Object.assign(hub, d);
            return json(200, { ok: true });
        }
        const photo = { ...hub };
        if (etat.retardGet) await etat.retardGet;
        return json(200, photo);
    };
    win.eval(SRC);
    await win.API.ready;
    return { API: win.API, envois, etat, stock: () => win.localStorage.getItem(CLE), tout: () => ({ [CLE]: win.localStorage.getItem(CLE) }) };
}
const laisser = () => new Promise((r) => setTimeout(r, 20));

test('page quittée avant la réponse : la suivante garde le choix, et le renvoie', async () => {
    const hub = { echelle: '100', theme: 'dark' };
    const a = await page({ hub, put: 'jamais' });
    a.API.me.saveSettings({ echelle: '130' });
    await laisser();
    assert.equal(hub.echelle, '100', 'le hub n’a rien reçu');
    const b = await page({ hub, garde: a.tout() });
    const s = await b.API.me.settings();
    assert.equal(s.echelle, '130');
    assert.equal(s.theme, 'dark', 'le reste vient du hub');
    await laisser();
    assert.equal(hub.echelle, '130', 'le choix est reparti');
    assert.equal(b.stock(), null, 'confirmé : plus rien en attente');
});

test('une lecture partie avant le clic ne défait pas le clic', async () => {
    const hub = { echelle: '100' };
    const p = await page({ hub });
    let finir; p.etat.retardGet = new Promise((r) => { finir = r; });
    const lecture = p.API.me.settings();
    await laisser();
    await p.API.me.saveSettings({ echelle: '130' });
    finir();
    assert.equal((await lecture).echelle, '130');
});

test('deux changements de suite : la confirmation du premier ne libère pas le second', async () => {
    const hub = {};
    const p = await page({ hub });
    const un = p.API.me.saveSettings({ echelle: '110' });
    p.API.me.saveSettings({ echelle: '130' });
    await un;
    assert.equal(JSON.parse(p.stock()).d.echelle, '130');
    await laisser();
    assert.equal(hub.echelle, '130');
    assert.equal(p.stock(), null);
});

test('un réglage refusé par le hub n’est pas renvoyé à chaque page', async () => {
    const p = await page({ hub: {}, put: 400 });
    await assert.rejects(p.API.me.saveSettings({ echelle: 'x' }));
    assert.equal(p.stock(), null);
});

test('ce qu’un autre compte a laissé en attente n’est pas pour moi', async () => {
    const hub = { echelle: '100' };
    const p = await page({ hub, garde: { [CLE]: JSON.stringify({ u: 2, d: { echelle: '150' } }) } });
    assert.equal((await p.API.me.settings()).echelle, '100');
    assert.equal(p.envois.length, 0);
});
