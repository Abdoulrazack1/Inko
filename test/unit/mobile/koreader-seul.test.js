// La page partagée avec KOReader, sans PC (MOB-35) : empreintes, compte, aller et retour.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const JS = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js');
const REGLES = require(path.join(JS, 'koreader-regles.js'));
const CODE = fs.readFileSync(path.join(JS, 'koreader-seul.js'), 'utf8');
const md5 = (v) => crypto.createHash('md5').update(v).digest('hex');
const pareil = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));

const LIVRE = crypto.randomBytes(20000);
const EMPREINTE = md5(Buffer.concat([0, 1024, 4096, 16384].reduce((l, p, i) => (i ? [...l, LIVRE.subarray(p, p + 1024)] : [LIVRE.subarray(0, 1024)]), [LIVRE.subarray(0, 1024)])));

/** Un faux serveur kosync, et un téléphone qui a un livre. */
function telephone({ strict = false } = {}) {
    const garde = new Map(), positions = new Map(), demandes = [], comptes = new Map([['nora', md5('sésame')]]), avances = new Map(), ecoutes = {};
    const srv = { vivant: true };
    const rep = (status, data) => ({ status, data });
    async function request({ url, method, headers, data }) {
        if (!srv.vivant) throw new Error('éteint');
        const chemin = new URL(url).pathname;
        demandes.push(`${method} ${chemin}`);
        if (chemin === '/users/create') { if (comptes.has(data.username)) return rep(402, { code: 2002 }); comptes.set(data.username, data.password); return rep(201, { username: data.username }); }
        if (comptes.get(headers['x-auth-user']) !== headers['x-auth-key']) return rep(401, { code: 2001 });
        if (chemin === '/users/auth') return rep(200, { authorized: 'OK' });
        if (method === 'PUT') { avances.set(data.document, { ...data, timestamp: Math.floor(Date.now() / 1000) }); return rep(200, { document: data.document }); }
        return rep(200, avances.get(chemin.split('/').pop()) || {});
    }
    const w = { URL, URLSearchParams, Response, Uint8Array, crypto: globalThis.crypto, setTimeout, clearTimeout, InkoKoreader: REGLES,
        localStorage: { getItem: (k) => garde.get(k) ?? null, setItem: (k, v) => garde.set(k, v), removeItem: (k) => garde.delete(k) },
        document: { visibilityState: 'visible', addEventListener: (n, f) => { ecoutes[n] = f; } }, addEventListener: () => {},
        INKO_FICHIERS_LOCAUX: { blob: async () => new File([LIVRE], 'Zadig.epub') },
        MH: { modeStrict: () => strict },
        Capacitor: { Plugins: { CapacitorHttp: { request } } } };
    w.window = w;
    vm.runInNewContext(CODE, w);
    return { S: w.InkoKoreaderSeul, garde, positions, demandes, avances, srv, comptes };
}
const relier = (t) => t.S.connecter({ serveur: 'https://ko.exemple.fr/', nom: 'nora', motDePasse: 'sésame' });

test('l’adresse : chiffrée dehors, en clair seulement chez soi', () => {
    const { S } = telephone();
    assert.equal(S.adresse(''), 'https://sync.koreader.rocks');
    assert.equal(S.adresse('ko.exemple.fr/sync/'), 'https://ko.exemple.fr/sync');
    assert.equal(S.adresse('192.168.1.20:8088/api/koreader'), 'http://192.168.1.20:8088/api/koreader');
    for (const t of ['http://ko.exemple.fr', 'http://1092.168.1.2.exemple.fr', 'http://10.exemple.fr', 'ftp://ko.exemple.fr', 'https://a:b@ko.exemple.fr', 'https://']) assert.throws(() => S.adresse(t), undefined, t);
});

test('le mot de passe n’est jamais gardé, et un refus ne garde rien', async () => {
    const t = telephone();
    await assert.rejects(t.S.connecter({ serveur: 'https://ko.exemple.fr', nom: 'nora', motDePasse: 'faux' }), /refusé/);
    assert.equal(t.garde.size, 0);
    pareil(await relier(t), { nom: 'nora', serveur: 'https://ko.exemple.fr', hote: 'ko.exemple.fr', refuse: false });
    assert.ok(![...t.garde.values()].join().includes('sésame'));
    await assert.rejects(t.S.connecter({ nom: 'nora', motDePasse: 'x', creer: true }), /déjà pris/);
    await t.S.connecter({ nom: 'jules', motDePasse: 'x', creer: true });
    assert.equal(t.comptes.get('jules'), md5('x'));
});

test('la liseuse a lu plus loin : le livre s’ouvre à son chapitre', async () => {
    const t = telephone();
    await relier(t);
    t.avances.set(EMPREINTE, { progress: '/body/DocFragment[8]/body/p[2]/text().4', percentage: 0.5, device: 'Kobo de Nora', device_id: 'K', timestamp: 1700 });
    pareil(await t.S.position('f1', 'epub', () => t.positions.get('f1')), { position: { mode: 'epub', chapter: 7, at: 1700000 }, appareil: 'Kobo de Nora' });
});

test('ce qu’on lit ici part, une fois, et notre propre envoi ne revient pas', async () => {
    const t = telephone();
    await relier(t);
    await t.S.position('f1', 'epub', () => t.positions.get('f1'));
    t.positions.set('f1', { mode: 'epub', chapter: 2, total: 10, at: Date.now() });
    await t.S.envoyer('f1');
    await t.S.envoyer('f1');
    assert.equal(t.demandes.filter((d) => d.startsWith('PUT')).length, 1);
    assert.equal(t.avances.get(EMPREINTE).progress, '/body/DocFragment[3]/body');
    pareil(await t.S.position('f1', 'epub', () => t.positions.get('f1')), { position: null });
});

test('ouvert sans réseau, il ne recouvre pas ce que la liseuse a lu depuis', async () => {
    const t = telephone();
    await relier(t);
    t.positions.set('f1', { mode: 'epub', chapter: 1, total: 10, at: 1000 });
    t.srv.vivant = false;
    await assert.rejects(t.S.position('f1', 'epub', () => t.positions.get('f1')));
    t.srv.vivant = true;
    t.avances.set(EMPREINTE, { progress: '/body/DocFragment[9]/body', device: 'Kobo', device_id: 'K', timestamp: 1700 });
    t.positions.set('f1', { mode: 'epub', chapter: 2, total: 10, at: Date.now() });
    await t.S.envoyer('f1');
    assert.equal(t.demandes.filter((d) => d.startsWith('PUT')).length, 0);
    assert.equal(t.avances.get(EMPREINTE).progress, '/body/DocFragment[9]/body');
});

test('une liseuse réglée sur le nom du fichier est comprise, et on lui répond de même', async () => {
    const t = telephone();
    await relier(t);
    t.avances.set(md5('Zadig.epub'), { progress: '/body/DocFragment[4]/body', device: 'Kobo', device_id: 'K', timestamp: 1700 });
    assert.equal((await t.S.position('f1', 'epub', () => t.positions.get('f1'))).position.chapter, 3);
    t.positions.set('f1', { mode: 'epub', chapter: 5, total: 10, at: Date.now() });
    await t.S.envoyer('f1');
    assert.equal(t.avances.get(md5('Zadig.epub')).progress, '/body/DocFragment[6]/body');
});

test('en mode strict, rien ne part', async () => {
    const t = telephone({ strict: true });
    await assert.rejects(relier(t), /Mode strict/);
    assert.equal(t.demandes.length, 0);
});

test('MD5 : le même que celui du serveur, à toutes les longueurs de bloc', () => {
    for (let n = 0; n < 200; n++) { const b = crypto.randomBytes(n); assert.equal(REGLES.md5Octets(new Uint8Array(b)), md5(b)); }
    assert.equal(REGLES.md5Texte('é œ 漢'), md5('é œ 漢'));
});
