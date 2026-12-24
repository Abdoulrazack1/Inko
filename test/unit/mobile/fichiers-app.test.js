'use strict';
// MOB-31 : dans l'application Android, un lien `download` et `navigator.share`
// passent par FichiersPlugin.java. Le greffon est imité ; la page ne change rien.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const CODE = fs.readFileSync(path.join(__dirname, '../../../web/assets/js/fichiers-app.js'), 'utf8');
const attendre = async (f) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((ok) => setTimeout(ok, 5)); };

function app({ ou = 'telechargements', dansApp = true, avant = () => {} } = {}) {
    const d = new JSDOM('<body><a id="lien" download="x.json">x</a></body>', { runScripts: 'outside-only', url: 'http://localhost/parametres.html' });
    const w = d.window, appels = [], dits = [], recus = new Map();
    let n = 0;
    w.URL.createObjectURL = () => 'blob:http://localhost/' + (++n);
    w.URL.revokeObjectURL = () => {};
    w.INKO_NATIF = { dansApp };
    w.MH = { toast: (t) => dits.push(t), err() {} };
    w.Capacitor = { Plugins: { InkoFichiers: {
        deposer: async (o) => { recus.set(o.nom, Buffer.concat([o.debut ? Buffer.alloc(0) : recus.get(o.nom), Buffer.from(o.donnees, 'base64')])); },
        enregistrer: async (o) => { appels.push(['enregistrer', { ...o }]); return { ou }; },
        partager: async (o) => { appels.push(['partager', { ...o }]); },
    } } };
    avant(w);
    w.eval(CODE);
    return { w, appels, dits, recus };
}

test('un export créé et oublié aussitôt arrive entier dans Téléchargements', async () => {
    const p = app();
    p.w.eval(`{ const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['é'.repeat(900000)], { type: 'application/json' }));
        a.download = 'inko/export: 1.json'; a.click(); URL.revokeObjectURL(a.href); }`);
    await attendre(() => p.dits.length);
    assert.deepEqual(p.appels, [['enregistrer', { nom: 'inko export 1.json', type: 'application/json' }]]);
    assert.equal(p.recus.get('inko export 1.json').toString('utf8'), 'é'.repeat(900000));
    assert.match(p.dits[0], /inko export 1\.json.*Téléchargements/);
});

test('plusieurs fichiers partent l’un après l’autre, une image va dans les photos', async () => {
    const p = app({ ou: 'photos' });
    p.w.eval(`for (const [n, t] of [['a.png', 'un'], ['b.png', 'deux']]) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t])); a.download = n; document.body.append(a); a.click(); a.remove(); }`);
    await attendre(() => p.dits.length === 2);
    assert.deepEqual(p.appels.map(([, o]) => o.nom + ' ' + o.type), ['a.png image/png', 'b.png image/png']);
    assert.match(p.dits[0], /photos/);
});

test('un export du PC se demande avec le jeton, et à lui seul', async () => {
    const vus = [];
    const p = app({ avant: (w) => { w.INKO_HUB = 'http://192.168.1.20:8088'; w.INKO_TOKEN = 'secret'; w.fetch = async (u, o) => { vus.push([u, o.headers?.Authorization]); return { ok: true, blob: async () => new w.Blob(['x']) }; }; } });
    p.w.eval(`for (const h of ['http://192.168.1.20:8088/api/me/history/export?format=csv', 'https://ailleurs.test/x.csv']) { const a = document.createElement('a'); a.href = h; a.download = 'h.csv'; a.click(); }`);
    await attendre(() => p.appels.length === 2);
    assert.deepEqual(vus, [['http://192.168.1.20:8088/api/me/history/export?format=csv', 'Bearer secret'], ['https://ailleurs.test/x.csv', undefined]]);
});

test('partager : un lien, un texte, un fichier', async () => {
    const p = app();
    await p.w.navigator.share({ title: 'Berserk', url: 'https://x.test/s' });
    assert.equal(p.w.navigator.canShare({ files: [] }), false);
    assert.equal(p.w.navigator.canShare({}), false);
    await p.w.eval(`navigator.share({ files: [new File(['livre'], 'Candide.epub')] })`);
    assert.deepEqual(p.appels, [
        ['partager', { titre: 'Berserk', texte: 'https://x.test/s', type: 'text/plain' }],
        ['partager', { type: 'application/epub+zip', nom: 'Candide.epub' }],
    ]);
    assert.equal(String(p.recus.get('Candide.epub')), 'livre');
});

test('dans un navigateur, rien n’est touché', () => {
    const p = app({ dansApp: false });
    assert.equal(p.w.navigator.share, undefined);
});
