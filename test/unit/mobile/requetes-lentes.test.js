// MOB-42 : dans l'app Android, une lecture de l'API du PC ne passe plus par le
// guichet des fichiers de l'app, qu'un PC éteint ou lent bloquait.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const lire = (f) => fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', f), 'utf8');
const PC = 'http://pc.test:8098';
function ouvrir({ android = true, reponse = json([]) } = {}) {
    const w = new JSDOM('<!doctype html><body></body>', { url: 'https://localhost/aide.html', runScripts: 'outside-only' }).window;
    const natif = [], web = [];
    Object.assign(w, { Response, Headers, INKO_HUB: PC, INKO_TOKEN: 'jeton' });
    w.fetch = async (u, o) => { web.push([o?.method || 'GET', String(u)]); return new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } }); };
    if (android) w.Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true, Plugins: { CapacitorHttp: { request: async (o) => { natif.push(o); return reponse(o); } } } };
    w.eval(lire('natif.js')); w.eval(lire('api.js'));
    return { w, natif, web };
}
function json(data, status = 200) { return () => ({ status, data, headers: { null: 'HTTP/1.1 200', 'Content-Type': 'application/json; charset=utf-8', 'X-Abîmé': 'é→' } }); }

test('une lecture passe par le client natif, avec le jeton, et rend la même chose', async () => {
    const p = ouvrir({ reponse: json([{ id: 'a' }]) });
    assert.equal(JSON.stringify(await p.w.API.sources.list()), '[{"id":"a"}]');
    const o = p.natif.find((x) => /\/sources/.test(x.url));
    assert.ok(o.url.startsWith(PC + '/api/'));
    assert.equal(o.headers.authorization, 'Bearer jeton');
    assert.ok(o.connectTimeout > 0, 'un PC éteint finit par être déclaré absent');
    assert.ok(!p.web.some(([m, u]) => m === 'GET' && /\/sources/.test(u)));
    p.w.close();
});

test('un texte seul reste du JSON : `null`, un mot, un nombre', async () => {
    for (const v of [null, 'mot', 3]) {
        const p = ouvrir({ reponse: json(v) });
        assert.equal(await (await p.w.fetch(PC + '/api/x', { headers: { Accept: 'application/json' } })).json(), v);
        p.w.close();
    }
});

test('une erreur du PC garde son message et son code', async () => {
    const p = ouvrir({ reponse: json({ error: 'Introuvable ici' }, 404) });
    await assert.rejects(p.w.API.sources.list(), (e) => e.status === 404 && e.message === 'Introuvable ici');
    p.w.close();
});

test('un PC injoignable reste une panne de réseau, une attente abandonnée un abandon', async () => {
    const p = ouvrir({ reponse: () => { throw new Error('ECONNREFUSED'); } });
    await assert.rejects(p.w.API.sources.list(), (e) => e.network === true);
    p.w.close();
    const q = ouvrir({ reponse: () => new Promise(() => {}) });
    const c = new AbortController(), r = q.w.fetch(PC + '/api/health', { signal: c.signal });
    c.abort();
    await assert.rejects(r, (e) => e.name === 'AbortError');
    q.w.close();
});

test('les fichiers, les écritures et tout ce qui n’est pas l’app Android gardent fetch', async () => {
    const p = ouvrir();
    p.natif.length = 0;
    await p.w.fetch('/assets/css/global.css');
    await p.w.fetch(PC + '/api/library/local/fichier/1', { headers: { Authorization: 'x' } });
    await p.w.fetch(PC + '/api/me/lists', { method: 'POST', headers: { Accept: 'application/json' } });
    assert.equal(p.natif.length, 0);
    p.w.close();
    const s = ouvrir({ android: false });
    await s.w.API.sources.list();
    assert.equal(s.natif.length, 0);
    s.w.close();
});
