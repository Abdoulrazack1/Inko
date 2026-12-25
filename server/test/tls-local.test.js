// CNF-10 : le hub parle aussi HTTPS, sur le même port, avec un certificat à lui.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const net = require('net');
const tls = require('tls');
const T = require('../lib/tls-local');

const cle = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey;

function demander(module, options, corps) {
    return new Promise((ok, ko) => {
        const r = module.request({ host: '127.0.0.1', agent: false, ...options }, (rep) => {
            const bouts = [];
            rep.on('data', (b) => bouts.push(b)).on('end', () => ok({ statut: rep.statusCode, corps: Buffer.concat(bouts).toString() }));
        });
        r.on('error', ko);
        r.end(corps);
    });
}

async function avecServeur(f) {
    const serveur = http.createServer((req, res) => {
        const h = crypto.createHash('sha256'); let n = 0;
        req.on('data', (b) => { h.update(b); n += b.length; }).on('end', () => {
            res.end(JSON.stringify({ chiffre: !!(/** @type {any} */ (req.socket)).encrypted, n, somme: h.digest('hex'), port: req.socket.localPort }));
        });
    });
    await new Promise((ok) => serveur.listen(0, '127.0.0.1', () => ok(null)));
    const { port } = /** @type {net.AddressInfo} */ (serveur.address());
    try { await f(port, await T.brancher(serveur, cle)); }
    finally { serveur.closeAllConnections(); await new Promise((ok) => serveur.close(ok)); }
}

test('le certificat est lisible, à son nom, et porte les adresses du hub', () => {
    const x = new crypto.X509Certificate(T.certifier({ cle, noms: ['localhost', 'nas.local'], adresses: ['192.168.1.34', '2001:db8::7'] }));
    assert.ok(x.verify(x.publicKey), 'signé par sa propre clé');
    assert.strictEqual(x.checkIP('192.168.1.34'), '192.168.1.34');
    assert.ok(x.checkIP('2001:db8::7'));
    assert.strictEqual(x.checkIP('192.168.1.35'), undefined);
    assert.strictEqual(x.checkHost('nas.local'), 'nas.local');
    assert.strictEqual(x.ca, false);
    const jours = (Date.parse(x.validTo) - Date.now()) / 86400e3;
    assert.ok(jours > 790 && jours < 825, 'accepté par tous les navigateurs : ' + jours);
});

test('refait, le certificat garde la même empreinte de clé', () => {
    const o = { cle, noms: ['localhost'], adresses: ['10.0.0.1'] };
    const [a, b] = [T.certifier(o), T.certifier({ ...o, adresses: ['10.0.0.2'] })].map((p) => new crypto.X509Certificate(p));
    assert.notStrictEqual(a.fingerprint256, b.fingerprint256);
    const de = (x) => crypto.createHash('sha256').update(x.publicKey.export({ type: 'spki', format: 'der' })).digest('base64url');
    assert.strictEqual(de(a), T.empreinte(cle));
    assert.strictEqual(de(b), T.empreinte(cle));
});

test('une adresse IPv6 raccourcie retrouve ses seize octets', () => {
    assert.strictEqual(T.octets('::1')?.toString('hex'), '0'.repeat(31) + '1');
    assert.strictEqual(T.octets('fd00:1::a:b')?.toString('hex'), 'fd00' + '0001' + '0'.repeat(16) + '000a' + '000b');
    assert.strictEqual(T.octets('nas.local'), null);
});

test('un seul port : http et https répondent, petits et gros envois entiers', () => avecServeur(async (port, vue) => {
    assert.strictEqual(vue, T.empreinte(cle));
    const gros = crypto.randomBytes(3e6), somme = crypto.createHash('sha256').update(gros).digest('hex');
    const ca = { rejectUnauthorized: false };   // l'épinglage est l'affaire du téléphone, essayé plus bas
    const [clair, chiffre, gc, gh] = (await Promise.all([
        demander(http, { port }), demander(https, { port, ...ca }),
        demander(http, { port, method: 'POST' }, gros), demander(https, { port, method: 'POST', ...ca }, gros),
    ])).map((r) => JSON.parse(r.corps));
    assert.strictEqual(clair.chiffre, false);
    assert.strictEqual(chiffre.chiffre, true);
    assert.strictEqual(chiffre.port, port, 'le port annoncé dans le QR est le bon');
    assert.strictEqual(gc.somme, somme);
    assert.strictEqual(gh.somme, somme);
}));

test('le certificat présenté est celui de la clé, et rien de vieux n’est négocié', () => avecServeur(async (port) => {
    const p = await new Promise((ok, ko) => { const s = tls.connect({ port, host: '127.0.0.1', rejectUnauthorized: false }, () => ok(s)); s.on('error', ko); });
    const der = crypto.createPublicKey(cle).export({ type: 'spki', format: 'der' });
    assert.strictEqual(crypto.createHash('sha256').update(der).digest('base64url'), T.empreinte(cle));
    assert.deepStrictEqual(new crypto.X509Certificate(p.getPeerCertificate().raw).publicKey.export({ type: 'spki', format: 'der' }), der);
    await new Promise((ok) => { p.on('close', ok); p.end(); });
    await assert.rejects(new Promise((ok, ko) => { tls.connect({ port, host: '127.0.0.1', rejectUnauthorized: false, maxVersion: 'TLSv1.1', minVersion: 'TLSv1' }, () => ok(null)).on('error', ko); }));
}));

test('une requête coupée en deux, et une poignée de main ratée, ne gênent personne', () => avecServeur(async (port) => {
    const s = net.connect(port, '127.0.0.1');
    s.write('G');
    await new Promise((ok) => setTimeout(ok, 50));
    s.write('ET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
    const rendu = await new Promise((ok) => { let t = ''; s.on('data', (d) => { t += d; }).on('end', () => ok(t)); });
    assert.match(rendu, /^HTTP\/1\.1 200/);
    const faux = net.connect(port, '127.0.0.1');
    faux.write(Buffer.from([0x16, 0, 0, 0, 1, 2, 3]));
    faux.on('error', () => {});
    await new Promise((ok) => faux.on('close', ok));
    assert.strictEqual((await demander(http, { port })).statut, 200);
}));

test('à la fermeture, une connexion chiffrée inactive ne retient pas le hub', () => avecServeur(async (port) => {
    const agent = new https.Agent({ keepAlive: true });
    await demander(https, { port, agent, rejectUnauthorized: false });
    // Le bilan est celui d'avecServeur : sa fermeture n'aboutirait jamais.
}));

test('INKO_HTTPS_LOCAL=0 laisse le serveur tel quel', async () => {
    process.env.INKO_HTTPS_LOCAL = '0';
    try { assert.strictEqual(await T.brancher(http.createServer(), cle), null); }
    finally { delete process.env.INKO_HTTPS_LOCAL; }
});
