// SEC-05 / SEC-06 / SEC-07
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');

const { messagePublic } = require('../lib/message-public');
const { compteLimiter, sansCache } = require('../middleware/security');

const silencieux = (fn) => { const w = console.warn; console.warn = () => {}; try { return fn(); } finally { console.warn = w; } };

test('SEC-05 : la ligne de commande curl ne sort pas', () => {
    const e = new Error('curl : Command failed: curl -s -f -L --compressed -m 30 -A Mozilla/5.0 https://site.exemple/manga/42');
    const r = silencieux(() => messagePublic(e, 'test'));
    assert.ok(!/curl|https?:|--compressed/.test(r.message), r.message);
    assert.match(r.message, /réf\. [0-9A-F]{4}/);
    assert.ok(r.code);
});

test('SEC-05 : les codes suivent la nature de la panne', () => {
    const code = (m) => silencieux(() => messagePublic(new Error(m))).code;
    assert.strictEqual(code('Command failed: curl … HTTP 403'), 'SOURCE_REFUSE');
    assert.strictEqual(code('Command failed: curl -m 30 … timed out'), 'SOURCE_LENTE');
    assert.strictEqual(code('connect ECONNREFUSED 10.0.0.2:443'), 'SOURCE_INDISPONIBLE');
});

test('SEC-05 : un message déjà lisible passe tel quel', () => {
    assert.deepStrictEqual(messagePublic(new Error('Source momentanément limitée - réessaie dans un instant')),
        { message: 'Source momentanément limitée - réessaie dans un instant' });
});

function serveur() {
    const app = express();
    app.use(cookieParser());
    app.use('/api/me', sansCache, compteLimiter);
    app.all('/api/me/x', (req, res) => res.json({ ok: true }));
    return new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
}
function appel(port, methode, jeton) {
    return new Promise((ok, ko) => {
        const r = http.request({ host: '127.0.0.1', port, path: '/api/me/x', method: methode, headers: jeton ? { Authorization: 'Bearer ' + jeton } : {} },
            (res) => { res.resume(); res.on('end', () => ok({ statut: res.statusCode, cache: res.headers['cache-control'] })); });
        r.on('error', ko); r.end();
    });
}

test('SEC-07 : les réponses du compte ne sont jamais mises en cache', async () => {
    const s = await serveur();
    try { assert.strictEqual((await appel(s.address().port, 'GET', 'a')).cache, 'no-store'); }
    finally { s.close(); }
});

test('SEC-06 : les écritures sont plafonnées PAR COMPTE, les lectures non', async () => {
    const avant = process.env.ACCOUNT_WRITE_RATE_MAX;
    const s = await serveur();
    try {
        const port = s.address().port;
        // Plafond local : 300 × facteur 10. On vérifie la séparation des
        // comptes et l'exemption des lectures plutôt que la valeur exacte.
        let refus = 0;
        for (let i = 0; i < 3010; i++) { if ((await appel(port, 'DELETE', 'compte-A')).statut === 429) { refus++; break; } }
        assert.strictEqual(refus, 1, 'un compte qui boucle finit refusé');
        assert.strictEqual((await appel(port, 'DELETE', 'compte-B')).statut, 200, 'un autre compte n’est pas pénalisé');
        assert.strictEqual((await appel(port, 'GET', 'compte-A')).statut, 200, 'les lectures ne sont pas comptées');
    } finally { s.close(); if (avant === undefined) delete process.env.ACCOUNT_WRITE_RATE_MAX; else process.env.ACCOUNT_WRITE_RATE_MAX = avant; }
});
