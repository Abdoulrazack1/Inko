// M46 : les extensions de romans sur le téléphone sans PC. Le moteur empaqueté
// tourne ici dans un contexte vide, comme dans son fil ; la garde du réseau et
// le texte rendu sont ceux de la page. L'app entière est essayée sur émulateur
// (scripts/mobile/essai-romans-app.js).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM } = require('jsdom');
const { construire } = require('../../../scripts/mobile/romans-moteur/construire');

const ROOT = path.join(__dirname, '..', '..', '..');
const js = (f) => fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', f), 'utf8');
const b64 = (s) => Buffer.from(s).toString('base64');
const simple = (x) => JSON.parse(JSON.stringify(x));

const EXTENSION = `var c = require('cheerio'), f = require('@libs/fetch'), s = require('@libs/novelStatus'), d = require('dayjs');
exports.default = {
  popularNovels: async function (n) { if (n > 1) return []; var $ = c.load(await f.fetchText('https://essai.invalid/liste')); return $('a').map(function (i, e) { return { name: $(e).text(), path: $(e).attr('href') }; }).get(); },
  searchNovels: async function (q) { var x = new URLSearchParams(); x.append('q', q); var r = await f.fetchApi('https://essai.invalid/c', { method: 'POST', body: x }); return [{ name: await r.text(), path: 'r/1' }]; },
  parseNovel: async function (p) { return { path: p, name: 'Fiche', status: s.NovelStatus.Ongoing, chapters: [{ name: 'Chapitre 1', path: p + '/1', releaseTime: d('2026-01-02').toISOString() }] }; },
  parseChapter: async function () { return '<p onclick="x()">Bonjour</p><script>x()</script><img src="/i.png">'; },
};`;

/** Le fil : il reçoit et envoie des messages, et n'a rien d'autre. */
function fil(repondre) {
    const recus = [], attentes = [];
    const self = vm.createContext({ ArrayBuffer, Uint8Array, TextEncoder, TextDecoder, URL, URLSearchParams, FormData, Headers, Request, Response, atob, btoa, setTimeout, clearTimeout, console });
    vm.runInContext('self = globalThis', self);
    const envoyer = (m) => self.onmessage({ data: m, origin: '' });
    self.postMessage = (m) => {
        if (m.type === 'demande') { recus.push(m); envoyer({ type: 'reponse', id: m.id, ...repondre(m) }); return; }
        const i = attentes.findIndex((a) => a.id === m.id);
        attentes.splice(i, 1)[0].ok(m);
    };
    const dire = (m) => new Promise((ok) => { attentes.push({ id: m.id, ok }); envoyer(m); });
    vm.runInContext(construire(require('esbuild'), 'chrome61'), self);
    return { dire, recus };
}

test('le moteur empaqueté : mêmes identifiants que sur le PC, demandes passées à l’app', async () => {
    const { dire, recus } = fil((m) => ({ status: 200, url: m.url, headers: {}, donnees: b64(m.method === 'POST' ? 'reçu' : '<a href="/r/été">Été</a>') }));
    const infos = { id: 'lnr-essai', nom: 'Essai', langue: 'fr', site: 'https://essai.invalid/', version: '1' };
    assert.equal((await dire({ type: 'charger', code: EXTENSION, infos })).type, 'pret');
    const appel = async (id, methode, ...args) => simple(await dire({ type: 'appel', id, methode, args }));

    // L'identifiant que rend le PC pour la même adresse, écrit ici : les paquets du serveur ne sont pas toujours installés.
    const DU_PC = 'aL3Ivw6l0w6k';
    const l = (await appel(1, 'popular', { limit: 5 })).valeur;
    assert.deepEqual(l.results.map((x) => [x.id, x.title]), [[DU_PC, 'Été']]);
    assert.equal((await appel(2, 'search', { q: 'à b' })).valeur.results[0].title, 'reçu');
    const post = recus.at(-1);
    assert.deepEqual([post.method, Buffer.from(post.corps, 'base64').toString()], ['POST', 'q=%C3%A0+b']);
    assert.match(post.headers['Content-Type'], /x-www-form-urlencoded/);
    const ch = (await appel(3, 'getChapters', l.results[0].id, {})).valeur.results;
    assert.deepEqual([ch.length, ch[0].publishedAt.slice(0, 4)], [1, '2026']);
    assert.equal((await appel(4, 'getText', ch[0].id)).valeur.content, '<p>Bonjour</p><img src="https://essai.invalid/i.png">');
    assert.equal((await appel(5, 'getText', '../x')).erreur.status, 404);
});

test('une extension qui réclame le disque ne se charge pas, et le dit', async () => {
    const r = await fil(() => ({})).dire({ type: 'charger', code: 'require("fs")', infos: {} });
    assert.equal(r.type, 'echec');
    assert.match(r.erreur.message, /« fs »/);
});

function page(repondre, strict = false) {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/sources.html', runScripts: 'outside-only' });
    const w = dom.window, demandes = [];
    w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
    w.MH = { modeStrict: () => strict };
    w.Capacitor = { Plugins: { CapacitorHttp: { request: async (q) => { demandes.push(q); return repondre(q); } } } };
    w.eval(js('romans-telephone.js'));
    return { w, R: w.INKO_ROMANS, demandes };
}

test('une extension ne sort pas des sites annoncés, même par une redirection', async () => {
    const { R, demandes } = page((q) => (q.url.endsWith('/loin') ? { status: 302, headers: { Location: 'http://192.168.1.1/admin' }, data: '' }
        : q.url.endsWith('/va') ? { status: 303, headers: { location: '/la' }, data: '' } : { status: 200, headers: { 'Content-Type': 'application/json' }, data: { a: 'é' } }));
    const hotes = ['essai.fr', '*.essai.fr'];
    for (const u of ['https://essai.fr/', 'https://www.essai.fr/x']) assert.equal(R._.autorise(u, hotes), true, u);
    for (const u of ['https://essai.fr.pirate.com/', 'https://monessai.fr/', 'https://essai.fr:8443/', 'https://essai.fr@pirate.com/', 'file:///etc/passwd', 'http://localhost/', 'x']) assert.equal(R._.autorise(u, hotes), false, u);
    await assert.rejects(R._.demander({ url: 'https://essai.fr/loin' }, hotes), /pas annoncé/);
    assert.deepEqual(demandes.map((q) => q.url), ['https://essai.fr/loin'], 'l’adresse interdite n’est jamais demandée');
    const r = await R._.demander({ url: 'https://essai.fr/va', method: 'POST', corps: b64('q=1'), headers: { 'Content-Type': 'text/plain', Accept: '*/*' } }, hotes);
    assert.equal(Buffer.from(r.donnees, 'base64').toString(), '{"a":"é"}', 'le greffon décode le JSON, l’extension le reçoit entier');
    assert.deepEqual([r.url, demandes.at(-1).method, simple(demandes.at(-1).headers)], ['https://essai.fr/la', 'GET', { Accept: '*/*' }]);
    assert.ok(demandes.every((q) => q.disableRedirects === true));
});

test('en mode strict, rien ne part du téléphone', async () => {
    const { R, demandes } = page(() => ({ status: 200, headers: {}, data: '' }), true);
    await assert.rejects(R._.demander({ url: 'https://essai.fr/' }, ['essai.fr']), (e) => e.code === 'MODE_STRICT');
    assert.equal(demandes.length, 0);
});

test('le texte rendu ne garde rien qui s’exécute', () => {
    const { R } = page(() => ({}));
    assert.equal(R._.propre('<p onclick="x()" style="a">Un <b>mot</b></p><script>x()</script><svg onload="x()"></svg><a href=" javascript:x()">l</a><img src="https://a.fr/i.png" onerror="x()"><iframe src="https://a.fr"></iframe>'),
        '<p>Un <b>mot</b></p><a>l</a><img src="https://a.fr/i.png">');
});

test('les sites permis sont lus comme sur le PC', () => {
    const { hotesValides } = require(path.join(ROOT, 'server', 'lib', 'isolement'));
    const motif = /HOTE_VALIDE = (\/.*\/i);/;
    assert.equal(motif.exec(js('romans-telephone.js'))[1], motif.exec(fs.readFileSync(path.join(ROOT, 'server', 'lib', 'isolement', 'index.js'), 'utf8'))[1]);
    const { sitesDe } = require(path.join(ROOT, 'web', 'assets', 'js', 'romans-regles.js'));
    assert.deepEqual(hotesValides(sitesDe('https://www.essai.fr/', 'x="https://api.essai.fr/a"; y="http://127.0.0.1/"; z="http://localhost/"')), ['essai.fr', '*.essai.fr', 'api.essai.fr']);
});
