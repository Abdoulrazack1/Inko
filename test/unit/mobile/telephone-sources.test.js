// MOB-13 : sur le téléphone sans PC, chaque ouverture de page rechargeait
// SushiScan, qui reconstruisait son index des titres adultes (une vingtaine
// d'appels à sushiscan.net) faute de pouvoir le garder ; et une page HTML
// servie par MangaDex finissait en « Unexpected token '<' ».
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const MOTEUR = lire('web', 'assets', 'js', 'extensions-navigateur.js');
const SUSHI = lire('extensions-community', 'sushiscan', 'index.js');

function fenetre() {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', runScripts: 'outside-only' });
    return dom.window;
}

test('le moteur garde les caches de /tmp d’une page à l’autre, et rien d’autre', () => {
    const w = fenetre();
    w.eval(MOTEUR);
    const fs1 = w.INKO_EXTENSIONS._fabriquerRequire()('fs');
    fs1.writeFileSync('/tmp/cache-essai.json', '{"a":1}');
    // « page suivante » : un nouveau moteur, le même stockage
    w.eval(MOTEUR);
    const fs2 = w.INKO_EXTENSIONS._fabriquerRequire()('fs');
    assert.strictEqual(fs2.readFileSync('/tmp/cache-essai.json', 'utf8'), '{"a":1}');
    assert.strictEqual(fs2.existsSync('/tmp/cache-essai.json'), true);
    assert.throws(() => fs2.readFileSync('/tmp/absent.json'), (e) => e.code === 'ENOENT');
    assert.throws(() => fs2.readFileSync('/data/secret'), /n’est pas disponible/);
    assert.throws(() => fs2.writeFileSync('/tmp/../x', 'y'), /n’est pas disponible/);
    assert.throws(() => fs2.unlinkSync('/tmp/cache-essai.json'), /n’est pas disponible/);
});

test('SushiScan rechargée sur une nouvelle page ne refait PAS son index adulte', async () => {
    let cheerio;
    try { cheerio = require(path.join(ROOT, 'server', 'node_modules', 'cheerio')); } catch (e) { return; }
    const w = fenetre();
    w.INKO_CHEERIO = cheerio;
    const appels = [];
    w.fetch = async (url) => {
        appels.push(String(url));
        const m = /\/genres\/([^/]+)\/(page\/(\d+)\/)?$/.exec(String(url));
        if (m && !m[2]) {
            const html = `<div class="listupd"><div class="bs"><a href="https://sushiscan.net/catalogue/titre-${m[1]}/" title="Titre ${m[1]}">
                <img src="https://sushiscan.net/c.jpg"><div class="tt">Titre ${m[1]}</div></a></div></div>`;
            return { ok: true, status: 200, text: async () => html };
        }
        return { ok: false, status: 404, text: async () => '' };
    };
    const avant = { log: console.log, warn: console.warn };
    console.log = () => {}; console.warn = () => {};
    try {
        const ouvrirUnePage = async () => {
            w.eval(MOTEUR);
            w.INKO_EXTENSIONS.charger('sushiscan', SUSHI);
            for (let i = 0; i < 40; i++) await new Promise(r => setTimeout(r, 20));
        };
        await ouvrirUnePage();
        const premiere = appels.filter(u => /\/genres\//.test(u)).length;
        assert.ok(premiere > 0, 'la première page construit l’index');
        assert.ok(w.localStorage.getItem('inko-fs:/tmp/inko-sushiscan-adult-v1.json'), 'et le garde');
        appels.length = 0;
        await ouvrirUnePage();
        assert.strictEqual(appels.filter(u => /\/genres\//.test(u)).length, 0,
            `la page suivante relit l’index au lieu de refaire ${premiere} appels`);
    } finally { console.log = avant.log; console.warn = avant.warn; }
});

test('une page HTML de MangaDex donne un message lisible, pas une erreur JSON', async () => {
    const w = fenetre();
    w.fetch = async () => ({ ok: true, status: 200, text: async () => '<!doctype html><title>Just a moment…</title>', json: async () => { throw new SyntaxError('Unexpected token \'<\''); } });
    w.eval(lire('web', 'assets', 'js', 'sources-embarquees.js'));
    const M = w.INKO_SOURCES_EMBARQUEES;
    await assert.rejects(M.defaut.popular({ limit: 1 }), (e) => {
        assert.match(e.message, /une page au lieu de données/);
        assert.ok(!/Unexpected token/.test(e.message));
        return true;
    });
});

test('avec le client natif, le statut est vérifié AVANT de lire le corps', async () => {
    const w = fenetre();
    w.Capacitor = { Plugins: { CapacitorHttp: { request: async () => ({ status: 503, data: '<html>maintenance</html>' }) } } };
    w.eval(lire('web', 'assets', 'js', 'sources-embarquees.js'));
    await assert.rejects(w.INKO_SOURCES_EMBARQUEES.defaut.popular({ limit: 1 }), /momentanément indisponible/);
});

test('la simulation de curl rend le code HTTP comme curl, et n’échoue qu’avec -f', async () => {
    const w = fenetre();
    w.fetch = async (url) => (/introuvable/.test(url)
        ? { ok: false, status: 404, text: async () => 'pas ici' }
        : { ok: true, status: 200, text: async () => 'corps' });
    w.eval(MOTEUR);
    const cp = w.INKO_EXTENSIONS._fabriquerRequire()('child_process');
    const curl = (args) => new Promise((ok) => cp.execFile('curl', args, {}, (err, sortie) => ok({ err, sortie })));
    const SEP = '\n@@CODE@@';
    let r = await curl(['-s', '-L', '-w', SEP + '%{http_code}', 'https://exemple.test/ok']);
    assert.strictEqual(r.sortie, 'corps' + SEP + '200');
    r = await curl(['-s', '-L', '-w', SEP + '%{http_code}', 'https://exemple.test/introuvable']);
    assert.strictEqual(r.err, null, 'sans -f, curl ne fait pas échouer un 404');
    assert.strictEqual(r.sortie, 'pas ici' + SEP + '404');
    r = await curl(['-s', '-f', '-L', 'https://exemple.test/introuvable']);
    assert.ok(r.err && /HTTP 404/.test(r.err.message), 'avec -f, il échoue');
    r = await curl(['-s', 'https://exemple.test/ok']);
    assert.strictEqual(r.sortie, 'corps', 'sans -w, rien n’est ajouté');
    // C51 : le délai demandé à curl atteint le client natif.
    const recus = [];
    w.Capacitor = { Plugins: { CapacitorHttp: { request: async (o) => { recus.push([o.connectTimeout, o.readTimeout]); return { data: 'x', status: 200, headers: {} }; } } } };
    await curl(['-s', '-m', '4', 'https://exemple.test/ok']);
    await curl(['-s', 'https://exemple.test/ok']);
    assert.deepStrictEqual(recus, [[4000, 4000], [20000, 20000]]);
    w.DecompressionStream = class {};   // un moteur récent : l'extension ouvre le .gz elle-même (sinon gz.test.js)
    // Un `.gz` demandé en octets arrive intact : le natif le rend en base64.
    const octets = Uint8Array.from([0x1f, 0x8b, 0, 255, 10]);
    w.Capacitor.Plugins.CapacitorHttp.request = async (o) => ({ data: o.responseType === 'arraybuffer' ? Buffer.from(octets).toString('base64') : 'texte', status: 200, headers: {} });
    const gz = await new Promise((ok) => cp.execFile('curl', ['-s', '-f', 'https://exemple.test/c.csv.gz'], { encoding: 'buffer' }, (err, o) => ok(err || [...o])));
    assert.deepStrictEqual(gz, [...octets]);
});
