// DSK-02 — revenir à la version précédente : la cible est calculée par le serveur.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const axios = require('axios');
const { precedente, _internes: { versionPrecedente } } = require('../controllers/update.controller');

const rel = (tag, plus = {}) => ({ tag_name: tag, draft: false, prerelease: false, published_at: '2026-01-01',
    assets: [{ name: 'Inko-Setup.exe', browser_download_url: 'https://x/' + tag + '/Inko-Setup.exe' }], ...plus });
function releases(liste) {
    const get = axios.get;
    axios.get = async () => { if (liste instanceof Error) throw liste; return { data: liste }; };
    return () => { axios.get = get; };
}
const avec = async (liste, f) => { const r = releases(liste); try { return await f(); } finally { r(); } };

test('la version juste en dessous, comparée en nombres et non en texte', async () => {
    const l = [rel('v2.10.0'), rel('v2.9.0'), rel('mobile-v1.4.1'), rel('v2.8.2'), rel('v2.11.0')];
    await avec(l, async () => {
        assert.equal((await versionPrecedente('2.10.0')).tag, 'v2.9.0');
        assert.equal((await versionPrecedente('v2.9.0')).tag, 'v2.8.2');
        assert.equal((await versionPrecedente('2.10.0')).url, 'https://x/v2.9.0/Inko-Setup.exe');
    });
});

test('ni brouillon, ni pré-version, ni release sans installeur', async () => {
    await avec([rel('v2.8.9', { draft: true }), rel('v2.8.8', { prerelease: true }), rel('v2.8.0')],
        async () => assert.equal((await versionPrecedente('2.9.0')).tag, 'v2.8.0'));
    await avec([rel('v2.8.0', { assets: [] })], async () => assert.equal(await versionPrecedente('2.9.0'), null));
    await avec([rel('v2.9.0')], async () => assert.equal(await versionPrecedente('2.9.0'), null));
});

test('hors de l’application installée : rien à proposer ; GitHub muet : c’est dit', async (t) => {
    const rep = () => ({ code: 200, status(c) { this.code = c; return this; }, json(j) { this.corps = j; return this; } });
    const avant = process.env.APP_VERSION;
    try {
        delete process.env.APP_VERSION;
        let r = rep(); await precedente({}, r);
        assert.deepStrictEqual(r.corps, { version: null });
        if (process.platform !== 'win32') return t.diagnostic('suite propre à Windows');
        process.env.APP_VERSION = '2.9.0';
        r = rep(); await avec(new Error('réseau'), () => precedente({}, r));
        assert.equal(r.code, 502);
        assert.match(r.corps.error, /GitHub ne répond pas/);
    } finally { if (avant === undefined) delete process.env.APP_VERSION; else process.env.APP_VERSION = avant; }
});
