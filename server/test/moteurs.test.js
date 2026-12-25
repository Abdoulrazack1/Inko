// ROM-15, ROM-16 : les moteurs du hub, contre un faux LibreTranslate et un faux Kokoro.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dossier = process.env.INKO_REGLAGES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-moteurs-'));
const M = require('../lib/moteurs');
process.env.INKO_VOIX_DIR = path.join(dossier, 'voix');
const sons = require('../lib/sons-gardes');

let srv, url, vus = [], lots = true, ensemble = 0, pic = 0;
before(async () => {
    srv = http.createServer((req, res) => {
        let corps = '';
        req.on('data', (d) => { corps += d; });
        req.on('end', () => {
            const d = corps ? JSON.parse(corps) : null, rendre = (n, x) => { res.writeHead(n, { 'content-type': 'application/json' }); res.end(JSON.stringify(x)); };
            vus.push([req.url, d]);
            if (req.url === '/parti/languages') { res.writeHead(302, { location: 'http://127.0.0.1:1/' }); return res.end(); }
            if (req.url === '/vide/languages') return rendre(200, { ok: true });
            if (req.url === '/languages') return rendre(200, [{ code: 'en', name: 'English', targets: ['en', 'fr', 'zh-Hans'] }, { code: 'fr', name: 'French', targets: ['en', 'fr'] }, { code: 'zh-Hans', name: 'Chinese', targets: ['en'] }]);
            if (req.url === '/kokoro/v1/audio/voices') return rendre(200, { voices: [{ id: 'ff_siwis', name: 'ff_siwis' }, 'af_heart', { name: 'Marie', language: 'fr_CA' }, { id: '<b>' }, null] });
            if (req.url === '/kokoro/v1/models') return rendre(200, { data: [{ id: 'tts-1' }, { id: 'kokoro' }] });
            if (req.url === '/kokoro/v1/audio/speech') {
                if (req.headers.authorization !== 'Bearer sesame') return rendre(401, {});
                res.writeHead(200, { 'content-type': 'audio/mpeg' });
                return res.end(d.input === 'muet' ? '{"error":"x"}' : Buffer.concat([Buffer.from([0xff, 0xf3, 0x40, 0xc4]), Buffer.from(`${d.voice}:${d.input}`)]));
            }
            if (!d) return rendre(404, {});
            if (d.api_key !== 'sesame') return rendre(403, { error: 'clé' });
            if (Array.isArray(d.q) && !lots) return rendre(400, { error: 'batch' });
            const t = (q) => `[${d.source}>${d.target}] ${q}`;
            pic = Math.max(pic, ++ensemble);
            setTimeout(() => { ensemble--; rendre(200, { translatedText: Array.isArray(d.q) ? d.q.map(t) : t(d.q) }); }, 30);
        });
    });
    await new Promise((f) => srv.listen(0, '127.0.0.1', f));
    url = `http://127.0.0.1:${srv.address().port}`;
});
after(async () => { await new Promise((f) => srv.close(f)); fs.rmSync(dossier, { recursive: true, force: true }); });

async function appeler(route, body = {}, params = {}) {
    let statut = 200, rendu;
    await route({ body, params }, { status(n) { statut = n; return this; }, json(x) { rendu = x; return this; } }, (e) => { throw e; });
    return { statut, ...rendu };
}
const regler = (body) => appeler(M.regler, body, { type: 'traduction' });
const traduire = (textes, de = 'en', vers = 'fr') => appeler(M.traduire, { de, vers, textes });

test('sans moteur : la page le sait, et traduire le dit', async () => {
    assert.deepEqual(await appeler(M.ouverts), { statut: 200, traduction: null, voix: null, texte: null, sens: null });
    assert.equal((await traduire(['Hello'])).statut, 404);
});

test('rien n’est gardé avant que le moteur ait répondu, clé comprise', async () => {
    assert.equal((await appeler(M.regler, { url }, { type: '__proto__' })).statut, 404);
    assert.match((await regler({ url: 'pas une adresse' })).error, /Exemple : http:\/\/192\.168\.1\.20:5000/);
    assert.match((await regler({ url: 'http://exemple.org' })).error, /https/);
    assert.match((await regler({ url: url + '/vide' })).error, /LibreTranslate/);
    assert.match((await regler({ url: url + '/ailleurs' })).error, /LibreTranslate/);
    assert.match((await regler({ url: url + '/parti' })).error, /redirige ailleurs/);
    assert.match((await regler({ url, cle: 'fausse' })).error, /refuse la clé/);
    assert.equal(fs.existsSync(path.join(dossier, 'moteurs.json')), false);

    assert.deepEqual(await regler({ url: url + '/', cle: 'sesame' }), { statut: 200, url, cle: true, langues: ['en', 'fr', 'zh-Hans'] });
    assert.ok(!fs.readFileSync(path.join(dossier, 'moteurs.json'), 'utf8').includes('sesame'));
    // Relu du disque ; la clé laissée vide est gardée.
    M._internes.reinitialiser();
    assert.equal((await regler({ url })).cle, true);
    const vu = await appeler(M.ouverts);
    assert.equal(vu.traduction.ailleurs, null);
    assert.ok(!JSON.stringify(vu).includes(url) && !JSON.stringify(vu).includes('sesame'));
});

test('un chapitre par lots, dans l’ordre, et jamais deux fois le même paragraphe', async () => {
    vus = [];
    assert.deepEqual((await traduire(['Hello', 'World'])).textes, ['[en>fr] Hello', '[en>fr] World']);
    assert.deepEqual((await traduire(['World', 'Moon', 'Hello'])).textes, ['[en>fr] World', '[en>fr] Moon', '[en>fr] Hello']);
    assert.deepEqual(vus.map(([, d]) => d.q), [['Hello', 'World'], 'Moon']);
    // « zh » est « zh-Hans » chez ce moteur ; une paire inconnue est dite.
    assert.deepEqual((await traduire(['Sea'], 'en', 'zh')).textes, ['[en>zh-Hans] Sea']);
    assert.equal((await traduire(['Mer'], 'fr', 'zh')).statut, 422);
    assert.equal((await traduire(['a'.repeat(8000), 'b'.repeat(8000), 'c'.repeat(8000)])).statut, 413);
    // Un serveur qui refuse les lots reçoit les paragraphes un à un.
    lots = false;
    assert.deepEqual((await traduire(['One', 'Two'])).textes, ['[en>fr] One', '[en>fr] Two']);
    lots = true;
});

test('deux demandes à la fois, les autres attendent leur tour', async () => {
    pic = 0;
    const l = await Promise.all(Array.from({ length: 7 }, (_, i) => traduire([`Texte ${i}`])));
    assert.ok(l.every((r, i) => r.textes[0] === `[en>fr] Texte ${i}`));
    assert.equal(pic, 2);
});

test('retiré, il n’en reste rien', async () => {
    assert.equal((await appeler(M.oublier, {}, { type: 'traduction' })).ok, true);
    assert.equal((await appeler(M.ouverts)).traduction, null);
    assert.equal((await appeler(M.oublier, {}, { type: 'traduction' })).statut, 404);
});

// ── Les voix (ROM-15) ───────────────────────────────────────
/** Le son rendu, ou l'erreur. */
async function parler(texte, voix = 'ff_siwis') {
    const r = { statut: 200 }, res = { status(n) { r.statut = n; return res; }, json(x) { r.error = x.error; }, type(t) { r.type = t; return res; }, set() { return res; }, send(b) { r.son = b.subarray(4).toString(); } };
    await M.parler({ body: { texte, voix } }, res, (e) => { throw e; });
    return r;
}
const reglerVoix = (chemin, cle) => appeler(M.regler, { url: url + chemin, cle }, { type: 'voix' });
const dits = () => vus.filter(([u]) => u.endsWith('/speech')).map(([, d]) => d.input);

test('voix : la liste ne suffit pas, le moteur doit avoir parlé', async () => {
    assert.equal((await parler('Bonjour.')).statut, 404);
    assert.match((await reglerVoix('/vide', '')).error, /pas celle d’un moteur de voix/);
    assert.match((await reglerVoix('/kokoro', '')).error, /refuse la clé/);
    assert.deepEqual(await reglerVoix('/kokoro', 'sesame'), { statut: 200, url: url + '/kokoro', cle: true, voix: 3, langues: ['fr', 'en'] });
    const { voix } = await appeler(M.ouverts);
    assert.deepEqual(voix, { modele: 'kokoro', ailleurs: null, voix: [{ id: 'ff_siwis', nom: 'Siwis', lang: 'fr' }, { id: 'af_heart', nom: 'Heart', lang: 'en-US' }, { id: 'Marie', nom: 'Marie', lang: 'fr-CA' }] });
});

test('voix : une phrase déjà dite se relit du disque, et demandée deux fois ne se dit qu’une', async () => {
    vus = [];
    const [a, b] = await Promise.all([parler('Il pleut.'), parler('Il pleut.')]);
    assert.deepEqual([a, b], [{ statut: 200, type: 'audio/mpeg', son: 'ff_siwis:Il pleut.' }, a]);
    assert.equal((await parler('Il pleut.', 'af_heart')).son, 'af_heart:Il pleut.');
    assert.equal((await parler('Il pleut.')).son, 'ff_siwis:Il pleut.');
    assert.deepEqual(dits(), ['Il pleut.', 'Il pleut.']);
    assert.match((await parler('muet')).error, /illisible/);
    assert.equal((await parler('Il pleut.', 'inconnue')).statut, 422);
    // Rien dans les noms de fichiers ne dit ce qui a été lu.
    const noms = fs.readdirSync(sons.dossier(), { recursive: true }).join(' ');
    assert.ok(noms && !/pleut|siwis/.test(noms));
});

test('voix : les moins écoutées partent les premières, et tout part avec le moteur', async () => {
    await sons.vider();
    for (const [n, age] of [['aa1', 300], ['bb2', 200], ['cc3', 100]]) {
        await sons.prendre(n, async () => Buffer.alloc(1000));
        const t = new Date(Date.now() - age * 1000);
        fs.utimesSync(path.join(sons.dossier(), n.slice(0, 2), n), t, t);
    }
    await sons.prendre('aa1', async () => { throw new Error('déjà là'); });
    await new Promise((f) => setTimeout(f, 50));
    await sons.ranger(2000);
    const reste = () => ['aa1', 'bb2', 'cc3'].filter((n) => fs.existsSync(path.join(sons.dossier(), n.slice(0, 2), n)));
    assert.deepEqual(reste(), ['aa1', 'cc3']);
    assert.equal((await appeler(M.oublier, {}, { type: 'voix' })).ok, true);
    assert.deepEqual(reste(), []);
});

// ── Le texte des bulles (LEC-15) ────────────────────────────
test('bulles : les langues installées se découvrent, et une bulle est recollée', async () => {
    const recus = [], faux = http.createServer((req, res) => {
        const bouts = [];
        req.on('data', (d) => bouts.push(d));
        req.on('end', () => {
            if (req.url !== '/tesseract') { res.writeHead(404); return res.end(); }
            const brut = Buffer.concat(bouts).toString('latin1'), o = JSON.parse(/name="options"\r\n\r\n(.*)\r\n/.exec(brut)[1]);
            assert.match(brut, /name="file"; filename="bulle"/);
            recus.push([...o.languages, o.pageSegmentationMethod]);
            const connue = ['eng', 'fra', 'jpn', 'jpn_vert'].includes(o.languages[0]);
            const stdout = { fra: 'JE N’Y CROIS PAS…\nC’EST impos-\nsible !\n\nEt toi ?\n\f', jpn_vert: 'お前 は\nもう\n' }[o.languages[0]] || '';
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ data: { exit: { code: connue ? 0 : 1, signal: null }, stderr: '', stdout: connue ? stdout : '' } }));
        });
    });
    await new Promise((f) => faux.listen(0, '127.0.0.1', f));
    try {
        const ici = `http://127.0.0.1:${faux.address().port}`, PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 1]).toString('base64');
        const lire = (corps) => appeler(M.lireTexte, { image: PNG, langue: 'fr', ...corps });
        assert.equal((await lire({})).statut, 404, 'sans moteur');
        assert.match((await appeler(M.regler, { url: ici + '/ailleurs' }, { type: 'texte' })).error, /Tesseract/);
        assert.deepEqual((await appeler(M.regler, { url: ici }, { type: 'texte' })).langues, ['fr', 'en', 'ja']);
        assert.deepEqual((await appeler(M.ouverts)).texte.ailleurs, null);
        assert.equal((await lire({})).texte, 'JE N’Y CROIS PAS… C’EST impossible !\nEt toi ?');
        assert.equal((await lire({ langue: 'ja', vertical: true })).texte, 'お前はもう');
        assert.deepEqual(recus.at(-1), ['jpn_vert', 5]);
        await lire({ langue: 'ja' });
        assert.deepEqual(recus.at(-1), ['jpn', 6]);
        // A11-07 : une case entière, où le texte est épars et les traits passent pour des lettres.
        assert.equal((await lire({ epars: true })).texte, 'JE N’Y CROIS PAS…\nC’EST impossible !\nEt toi ?');
        assert.deepEqual(recus.at(-1), ['fra', 11]);
        const { recollerEpars } = require('../lib/moteurs/texte');
        assert.equal(recollerEpars('| |\n\nWHERE ARE\n\nYOU?\n\n~ j\n\n=— /\n\nHERE!\n', 'en'), 'WHERE ARE YOU?\nHERE!');
        assert.equal((await lire({ langue: 'ko' })).statut, 422);
        assert.equal((await lire({ image: Buffer.from('<svg>').toString('base64') })).statut, 415);
    } finally { await appeler(M.oublier, {}, { type: 'texte' }); await new Promise((f) => faux.close(f)); }
});
