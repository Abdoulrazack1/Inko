// SRC-14 : une extension LNReader, du catalogue au chapitre lu, avec un faux
// dépôt et une extension d'essai écrite comme celles de LNReader.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-romans-'));
process.env.INKO_REGLAGES_DIR = path.join(TMP, 'reglages');
process.env.INKO_ROMANS_DIR = path.join(TMP, 'romans');

const EXTENSION = (version) => `
var f = require('@libs/fetch'), s = require('@libs/novelStatus'), c = require('cheerio'), d = require('dayjs');
exports.default = {
  id: 'essai', name: 'Essai', version: '${version}', site: 'https://essai.invalid/', filters: { tri: { type: 'Picker', value: 'vues' } },
  popularNovels: async function (n, o) {
    if (n > 3) return [{ name: 'Roman 30', path: 'roman/30' }];
    var l = []; for (var i = 1; i <= 10; i++) l.push({ name: (o.showLatestNovels ? 'Récent ' : 'Roman ') + ((n - 1) * 10 + i), path: 'roman/' + ((n - 1) * 10 + i), cover: '/c/' + i + '.jpg' });
    return l;
  },
  searchNovels: async function (q, n) { return n > 1 ? [] : [{ name: q, path: 'roman/%D8%B1%D9%88' }]; },
  parseNovel: async function (p) { return { path: p, name: 'Fiche ' + p, summary: 'Résumé', author: 'Autrice', genres: 'Action, Adult', status: s.NovelStatus.OnHiatus, totalPages: 2, chapters: [] }; },
  parsePage: async function (p, n) { return { chapters: [{ name: 'Chapitre ' + n, path: p + '/ch-' + n, releaseTime: d('2026-01-0' + n).toISOString() }] }; },
  parseChapter: async function (p) {
    if (/ch-1$/.test(p)) return c.load('<div id="t"><p>Bonjour ' + p + '</p></div>')('#t').html();
    if (/ch-2$/.test(p)) return '<p> &nbsp; </p>';
    await f.fetchApi('https://ailleurs.invalid/x'); return 'x';
  },
};`;
let srv, R, loader, code = EXTENSION('1.0.0'), version = '1.0.0', muet = false;
const appeler = (fn, req = {}) => new Promise((ok, non) => {
    let statut = 200;
    const res = { status(n) { statut = n; return res; }, json: (corps) => ok({ statut, corps }) };
    fn({ query: {}, body: {}, params: {}, ...req }, res, non);
});
before(async () => {
    srv = http.createServer((q, r) => {
        const base = `http://127.0.0.1:${srv.address().port}/d/`;
        if (muet) { r.writeHead(500); return r.end(); }
        if (q.url === '/d/.dist/plugins.min.json') return r.end(JSON.stringify([
            { id: 'essai', name: 'Essai', site: 'https://essai.invalid/', lang: 'Français', version, url: base + 'essai.js' },
            { id: 'casse', name: 'Cassée', site: 'https://casse.invalid/', lang: '\u200eالعربية', version: '1.0.0', url: base + 'casse.js' },
            { id: 'dehors', name: 'Dehors', site: 'https://x.invalid/', lang: 'English', version: '1.0.0', url: 'https://ailleurs.invalid/x.js' },
            { id: 'komga', name: 'Komga', site: 'url', lang: 'Multi', version: '1.0.0', url: base + 'komga.js' },
        ]));
        r.end(q.url === '/d/essai.js' ? code : 'require("fs")');
    });
    await new Promise((f) => srv.listen(0, '127.0.0.1', f));
    process.env.INKO_ROMANS_DEPOT = `http://127.0.0.1:${srv.address().port}/d/`;
    R = require('../lib/romans');
    loader = require('../extensions/loader');
});
after(async () => {
    for (const s of loader.getAll()) if (typeof s._arreter === 'function') s._arreter();
    await new Promise((f) => srv.close(f));
    fs.rmSync(TMP, { recursive: true, force: true });
});

test('rien n’est proposé ni installable avant d’ajouter le catalogue', async () => {
    assert.deepEqual((await appeler(R.lister)).corps, { catalogue: false, panne: '', extensions: [] });
    const r = await appeler(R.agir, { body: { id: 'lnr-essai', action: 'installer' } });
    assert.equal(r.statut, 409);
    muet = true;
    assert.equal((await appeler(R.reglerCatalogue, { body: { actif: true } })).statut, 502);
    muet = false;
    assert.equal((await appeler(R.resume)).corps.catalogue, false, 'un catalogue muet n’est pas ajouté');
});

test('le catalogue : langues lues, extensions hors du dépôt ou sans site écartées', async () => {
    const { corps } = await appeler(R.reglerCatalogue, { body: { actif: true } });
    assert.deepEqual(corps.extensions.map((x) => [x.id, x.langue, x.installee]), [['lnr-casse', 'ar', false], ['lnr-essai', 'fr', false]]);
    assert.ok(corps.extensions.every((x) => !('url' in x)));
});

test('une extension illisible n’est pas installée, et le dit', async () => {
    const r = await appeler(R.agir, { body: { id: 'lnr-casse', action: 'installer' } });
    assert.equal(r.statut, 502);
    assert.match(r.corps.error, /« Cassée » ne se charge pas : .*« fs »/);
    assert.equal(loader.get('lnr-casse'), null);
});

test('installée, elle devient une source : listes, fiche, chapitres, texte', async () => {
    assert.equal((await appeler(R.agir, { body: { id: 'lnr-essai', action: 'installer' } })).statut, 200);
    const s = loader.get('lnr-essai');
    assert.equal(require('../lib/source-interface').validateSource(s).ok, true);
    assert.equal(s.type, 'novel');
    assert.deepEqual(s.hotesDeclares.slice(0, 3), ['essai.invalid', '*.essai.invalid', 'ailleurs.invalid']);
    const m = loader.manifest().find((x) => x.id === 'lnr-essai');
    assert.equal(m.romans && m.isolee, true);

    const a = await s.popular({ limit: 24, offset: 0 }), b = await s.popular({ limit: 24, offset: 24 });
    assert.equal(a.results.length, 24);
    assert.equal(a.results[0].cover, 'https://essai.invalid/c/1.jpg');
    assert.deepEqual([b.results.length, b.total], [6, 30], 'une page déjà vue marque la fin');
    assert.equal((await s.latest({ limit: 5 })).results[0].title, 'Récent 1');

    const [t] = (await s.search({ q: 'titre' })).results;
    const f = await s.getManga(t.id);
    assert.equal(f.title, 'Fiche roman/%D8%B1%D9%88', 'le chemin revient tel quel');
    assert.deepEqual([f.status, f.contentRating, f.author], ['hiatus', 'erotica', 'Autrice']);
    const ch = await s.getChapters(t.id);
    assert.deepEqual(ch.results.map((c) => [c.chapter, c.title]), [[2, 'Chapitre 2'], [1, 'Chapitre 1']]);
    assert.match((await s.getText(ch.results[1].id)).content, /^<p>Bonjour roman/);
    await assert.rejects(s.getText(ch.results[0].id), /vide sur le site/);
});

test('une mise à jour attend un clic ; un fichier modifié est refusé', async () => {
    version = '1.1.0'; code = EXTENSION(version);
    const vu = (await appeler(R.lister, { query: { frais: '1' } })).corps.extensions.find((x) => x.id === 'lnr-essai');
    assert.deepEqual([vu.installee, vu.maj], [true, true]);
    assert.equal(loader.get('lnr-essai').version, '1.0.0');
    await appeler(R.agir, { body: { id: 'lnr-essai', action: 'majour' } });
    assert.equal(loader.get('lnr-essai').version, '1.1.0');

    const f = path.join(process.env.INKO_ROMANS_DIR, 'lnr-essai', 'extension.js');
    fs.appendFileSync(f, '\n// ajouté');
    loader.reload();
    assert.equal(loader.get('lnr-essai'), null);
});

test('le dépôt en panne : les installées se retirent quand même', async () => {
    muet = true; R._internes.oublierCatalogue();
    const { corps } = await appeler(R.lister);
    assert.match(corps.panne, /ne répond pas/);
    assert.deepEqual(corps.extensions.map((x) => x.id), ['lnr-essai']);
    assert.equal((await appeler(R.agir, { body: { id: 'lnr-essai', action: 'retirer' } })).statut, 200);
    assert.equal(fs.existsSync(path.join(process.env.INKO_ROMANS_DIR, 'lnr-essai')), false);
    for (const id of ['../../x', 'constructor', '__proto__']) assert.equal((await appeler(R.agir, { body: { id, action: 'retirer' } })).statut, 404, id);
    muet = false;
});

test('identifiants : tout chemin revient tel quel, ou n’est pas proposé', () => {
    const { versId, versChemin, numero } = require('../lib/romans/adaptateur')._internes;
    for (const c of ['/novel/x', 'a/%E0%B8%81', 'a/%e0%b8%81', 'a/%E0%b8%81', 'a/%2F%zz', 'https://x.org/?a=é&b=1#c', 'ß/日本']) assert.equal(versChemin(versId(c)), c);
    assert.ok(versId('a/' + '%E0%B8%81'.repeat(30)).length <= 191);
    assert.equal(versId('x'.repeat(400)), null);
    assert.equal(versId(''), null);
    assert.throws(() => versChemin('../x'), (e) => e.status === 404);
    assert.deepEqual([numero({ name: 'Chapitre 12,5 : fin' }, 0), numero({ name: 'Prologue' }, 4), numero({ name: 'x', chapterNumber: 7 }, 0)], [12.5, 5, 7]);
});

test('ce que LNReader fournit à ses extensions', async () => {
    const { demander, _internes: B } = require('../lib/romans/bibliotheques');
    assert.throws(() => demander('fs'), /ne fournit pas/);
    const cle = crypto.randomBytes(32), nonce = crypto.randomBytes(12);
    assert.equal(Buffer.from(B.gcm(cle, nonce).decrypt(B.gcm(cle, nonce).encrypt(Buffer.from('ok')))).toString(), 'ok');
    assert.equal(B.isChallengeHtml('<title>Just a moment...</title>'), true);
    assert.throws(() => B.checkResponse(new Response('', { status: 403 })), /Inko ne la contourne pas/);
    assert.deepEqual(await demander('@libs/fetch').fetchViaWebview(), { ok: false, html: '' });

    const recu = [];
    const s = http.createServer((q, r) => {
        let c = ''; q.on('data', (d) => { c += d; }); q.on('end', () => {
            recu.push([q.method, c, q.headers['user-agent']]);
            if (q.url === '/va') { r.writeHead(302, { location: '/la' }); return r.end(); }
            r.writeHead(q.url === '/non' ? 404 : 200, { 'content-type': 'text/html' }); r.end(Buffer.from([0xe9]));
        });
    });
    await new Promise((f) => s.listen(0, '127.0.0.1', f));
    const u = `http://127.0.0.1:${s.address().port}`;
    try {
        const r = await B.fetchApi(u + '/va');
        assert.deepEqual([r.status, r.ok, r.url], [200, true, u + '/la']);
        assert.equal(await B.fetchText(u + '/la', {}, 'latin1'), 'é');
        assert.equal(await B.fetchText(u + '/non'), '');
        await B.fetchApi(u + '/la', { method: 'POST', body: '{"a": 1}', headers: { 'content-type': 'application/json', 'user-agent': 'moi' } });
        assert.deepEqual(recu.at(-1), ['POST', '{"a": 1}', 'moi']);
    } finally { await new Promise((f) => s.close(f)); }
});
