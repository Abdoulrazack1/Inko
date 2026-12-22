// PAGE-13 : importer par adresse n'ouvre ni le réseau interne ni un relais.
'use strict';
process.env.NODE_ENV = 'test';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const express = require('express');
const I = require('../lib/import-adresse');

const ZIP = Buffer.concat([Buffer.from([0x50, 0x4B, 3, 4]), Buffer.alloc(5000, 7)]);
const MOBI = Buffer.concat([Buffer.alloc(60, 1), Buffer.from('BOOKMOBI'), Buffer.alloc(3000, 2)]);
const FB2 = Buffer.from('<?xml version="1.0" encoding="windows-1251"?>\n<FictionBook xmlns="x"></FictionBook>');
let site, port;
before(async () => {
    site = http.createServer((req, res) => {
        const u = req.url;
        if (u === '/livre%20un.epub') return res.end(ZIP);
        if (u === '/goutte') { res.setHeader('content-type', 'application/epub+zip'); res.write(ZIP.subarray(0, 2)); return setTimeout(() => res.end(ZIP.subarray(2)), 30); }
        if (u === '/kindle') return res.end(MOBI);
        if (u === '/conte') return res.end(FB2);
        if (u === '/page') return res.end('<html>pas un livre</html>');
        if (u === '/interne') { res.writeHead(302, { location: 'http://169.254.169.254/latest' }); return res.end(); }
        if (u === '/boucle') { res.writeHead(302, { location: '/boucle' }); return res.end(); }
        if (u === '/enorme') { res.writeHead(200, { 'content-length': 400 * 1024 * 1024 }); return res.write(ZIP); }
        if (u === '/coupe') { res.writeHead(200, { 'content-length': 9000 }); res.write(ZIP); return setTimeout(() => req.socket.destroy(), 20); }
        res.statusCode = 404;
        return res.end();
    });
    await new Promise((ok) => site.listen(0, '127.0.0.1', ok));
    port = site.address().port;
});
after(() => { site.closeAllConnections(); site.close(); });
// Le faux site vit sur 127.0.0.1 : seule cette adresse est admise ici.
const saufLeSite = (ip) => ip !== '127.0.0.1';
const resoudre = (h, o, cb) => cb(null, [{ address: h === 'mixte.test' ? '10.0.0.1' : '127.0.0.1', family: 4 }]);
const ouvrir = (c) => I.ouvrir(c.startsWith('/') ? `http://livres.test:${port}${c}` : c, { interdite: saufLeSite, resoudre });

test('les adresses internes sont refusées, sous toutes leurs formes', async () => {
    for (const a of ['http://127.0.0.1/x', 'http://localhost/x', 'http://2130706433/x', 'http://[::1]/', 'http://[::ffff:10.0.0.1]/', 'http://192.168.1.1/a.epub', 'http://nas.local/a'])
        await assert.rejects(I.ouvrir(a), /interne/, a);
    await assert.rejects(ouvrir('http://mixte.test/x'), /interne/, 'nom public, adresse privée');
    await assert.rejects(ouvrir('/interne'), /interne/, 'redirection');
    for (const a of ['file:///etc/passwd', 'ftp://x/y', 'rien', 'http://a:b@x.test/']) await assert.rejects(I.ouvrir(a), { status: 400 }, a);
});

test('redirections, absence et taille', async () => {
    await assert.rejects(ouvrir('/boucle'), /redirections/);
    await assert.rejects(ouvrir('/absent'), /Aucun fichier/);
    await assert.rejects(ouvrir('/enorme'), { status: 413 });
});

test('le fichier arrive entier et nommé ; une page web est refusée', async () => {
    const app = express();
    app.use(express.json());
    const image = require('../controllers/image.controller');
    const vrai = image._internes.ipIsPrivate;
    const dns = require('dns');
    const vraiDns = dns.lookup;
    app.post('/i', (req, res, next) => I.servir(req, res, next));
    const hub = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    try {
        const base = `http://127.0.0.1:${hub.address().port}/i`;
        const demander = (adresse) => fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ adresse }) });
        const refuse = await demander(`http://127.0.0.1:${port}/livre%20un.epub`);
        assert.equal(refuse.status, 400);
        image._internes.ipIsPrivate = saufLeSite;
        const r = await demander(`http://127.0.0.1:${port}/livre%20un.epub`);
        assert.equal(decodeURIComponent(r.headers.get('x-nom-fichier')), 'livre un.epub');
        assert.deepEqual(Buffer.from(await r.arrayBuffer()), ZIP);
        const g = await demander(`http://127.0.0.1:${port}/goutte`);
        assert.equal(g.headers.get('x-nom-fichier'), 'goutte.epub');
        assert.deepEqual(Buffer.from(await g.arrayBuffer()), ZIP, 'en-tête reçu en deux morceaux');
        for (const [chemin, nom, attendu] of [['kindle', 'kindle.mobi', MOBI], ['conte', 'conte.fb2', FB2]]) {      // FMT-06 ; le FB2 est plus court que l'en-tête attendu
            const l = await demander(`http://127.0.0.1:${port}/${chemin}`);
            assert.equal(l.headers.get('x-nom-fichier'), nom);
            assert.deepEqual(Buffer.from(await l.arrayBuffer()), attendu);
        }
        const p = await demander(`http://127.0.0.1:${port}/page`);
        assert.equal(p.status, 415);
        assert.doesNotMatch(await p.text(), /html/);
        await assert.rejects(demander(`http://127.0.0.1:${port}/coupe`).then((x) => x.arrayBuffer()), undefined, 'un fichier coupé ne passe pas pour entier');
    } finally { image._internes.ipIsPrivate = vrai; dns.lookup = vraiDns; hub.closeAllConnections(); hub.close(); }
});

test('le nom proposé par le site ne sort pas du dossier', () => {
    const u = new URL('https://x.test/a/b.epub');
    assert.equal(I.nomDe(u, 'attachment; filename="../../x\\y.epub"'), 'y.epub');
    assert.equal(I.nomDe(u, "attachment; filename*=UTF-8''%C3%89t%C3%A9.pdf"), 'Été.pdf');
    assert.equal(I.nomDe(u), 'b.epub');
});
