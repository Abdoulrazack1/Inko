// ROM-16 : le moteur de traduction du hub, contre un faux LibreTranslate.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dossier = process.env.INKO_REGLAGES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-moteurs-'));
const M = require('../lib/moteurs');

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
    assert.deepEqual(await appeler(M.ouverts), { statut: 200, traduction: null });
    assert.equal((await traduire(['Hello'])).statut, 404);
});

test('rien n’est gardé avant que le moteur ait répondu, clé comprise', async () => {
    assert.equal((await appeler(M.regler, { url }, { type: '__proto__' })).statut, 404);
    assert.match((await regler({ url: 'pas une adresse' })).error, /Exemple : http:\/\/192\.168\.1\.20:5000/);
    assert.match((await regler({ url: 'http://exemple.org' })).error, /https/);
    assert.match((await regler({ url: url + '/vide' })).error, /LibreTranslate/);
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
