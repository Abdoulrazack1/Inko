'use strict';
// MOB-30 : sans PC, le téléphone envoie lui-même vers Discord, Telegram, ntfy…
// Les services sont imités ; les règles et les messages sont ceux du hub.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const lire = (f) => fs.readFileSync(path.join(__dirname, '../../../web/assets/js', f), 'utf8');
const JETON = '123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

function monde(repond = () => ({ status: 200, headers: {}, data: {} })) {
    const m = new Map(), envois = [];
    const w = { URL, TextEncoder, btoa, Date, console, Promise, strict: false,
        localStorage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) },
        Capacitor: { Plugins: { CapacitorHttp: { request: async (o) => { const d = JSON.parse(JSON.stringify(o)); envois.push(d); return repond(d); } } } } };
    w.MH = { modeStrict: () => w.strict };
    w.window = w; w.self = w;
    vm.createContext(w);
    vm.runInContext(lire('canaux-regles.js'), w); vm.runInContext(lire('canaux-seul.js'), w);
    const C = w.InkoCanauxSeul;
    return { w, C, m, envois, route: async (...a) => JSON.parse(JSON.stringify(await C.repondre(...a))) };
}

test('relier un canal envoie un essai ; rien n’est gardé s’il n’arrive pas', async () => {
    let statut = 404;
    const p = monde(() => ({ status: statut, headers: {}, data: '{"message":"Unknown Webhook"}' }));
    const discord = { type: 'discord', adresse: 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz' };
    await assert.rejects(p.C.repondre('POST', null, null, discord), (e) => /webhook a été supprimé/.test(e.data.error));
    assert.equal(p.m.size, 0);
    statut = 204;
    const { canal } = await p.route('POST', null, null, discord);
    assert.deepEqual([canal.nom, canal.cible, canal.actif, canal.erreur], ['Discord', 'discord.com', true, null]);
    assert.deepEqual([p.envois[1].headers['Content-Type'], p.envois[1].disableRedirects, p.envois[1].data.embeds[0].title], ['application/json', true, 'Inko est relié']);
    const l = await p.route('GET', undefined, undefined);
    assert.equal(l.canaux.length, 1);
    assert.ok(!JSON.stringify(l).includes('abcdefgh'), 'le lien ne ressort jamais');
    await assert.rejects(p.C.repondre('POST', null, null, { type: 'email', adresse: 'a@b.fr' }), /Choisis un canal/);
    await p.route('DELETE', String(canal.id));
    assert.equal(p.m.size, 0, 'le dernier retiré ne laisse rien');
});

test('Telegram trouve la conversation, et un refus se lit', async () => {
    let recus = [];
    const p = monde((d) => ({ status: 200, headers: {}, data: d.method === 'GET' ? { ok: true, result: recus } : { ok: true } }));
    await assert.rejects(p.C.repondre('POST', null, null, { type: 'telegram', jeton: JETON }), /envoie-lui un message/);
    recus = [{ message: { chat: { id: 99 } } }];
    assert.equal((await p.route('POST', null, null, { type: 'telegram', jeton: JETON })).canal.cible, 'conversation 99');
    assert.equal(p.envois.at(-1).data.chat_id, '99');
});

test('plusieurs nouveautés font un message, un canal en pause se tait, un échec s’écrit', async () => {
    let statut = 200;
    const p = monde((d) => ({ status: /rate/.test(d.url) ? statut : 200, headers: {}, data: '' }));
    p.C.ajouter({ title: 'Nouveau chapitre', body: 'Perdue', type: 'new_chapter' });
    assert.equal(p.m.size, 0, 'sans canal, rien ne s’accumule');
    await p.route('POST', null, null, { type: 'ntfy', adresse: 'https://ntfy.sh/rate' });
    const { canal } = await p.route('POST', null, null, { type: 'webhook', adresse: 'http://192.168.1.20/x', jeton: 'clef' });
    await p.route('PUT', String(canal.id), null, { actif: false });
    p.envois.length = 0;
    p.C.ajouter({ title: 'Nouveau chapitre', body: 'A · Chap. 6', type: 'new_chapter' });
    p.C.ajouter({ title: 'Et 2 autres séries', body: 'B, C', type: 'resume', groupe: 'g' });
    p.C.ajouter({ title: 'Et 3 autres séries', body: 'B, C, D', type: 'resume', groupe: 'g' });
    statut = 429;
    await p.C.vider(); await p.C.vider();
    assert.equal(p.envois.length, 1);
    assert.equal(p.envois[0].data, '• A · Chap. 6\n• B, C, D');
    const { canaux } = await p.route('GET');
    assert.match(canaux[0].erreur, /attendre un peu/);
    await p.route('PUT', String(canal.id), null, { actif: true });
    statut = 200;
    p.C.ajouter({ title: 'Nouveau chapitre', body: 'A · Chap. 7', type: 'new_chapter' });
    await p.C.vider();
    assert.deepEqual(p.envois.slice(1).map((e) => e.headers.Authorization || ''), ['', 'Bearer clef']);
    assert.equal((await p.route('GET')).canaux[0].erreur, null);
});

test('en mode strict, rien ne part', async () => {
    const p = monde();
    await p.route('POST', null, null, { type: 'ntfy', adresse: 'https://ntfy.sh/sujet' });
    p.C.ajouter({ title: 'x', body: 'y' });
    p.w.strict = true; p.envois.length = 0;
    await p.C.vider();
    await assert.rejects(p.C.repondre('POST', '1', 'essai'), /Mode strict/);
    assert.equal(p.envois.length, 0);
    p.w.strict = false;
    await p.C.vider();
    assert.equal(p.envois.length, 1, 'ce qui attendait part ensuite');
});
