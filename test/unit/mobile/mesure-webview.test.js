'use strict';
// PER-12 : la mesure elle-même demande un émulateur (android-emulateur.yml).
// Ici, ce qu'elle en conclut : un contenu jamais apparu n'est pas « 0 ms ».
const test = require('node:test');
const assert = require('node:assert/strict');
const { depassements, PAGES } = require('../../../scripts/mobile/mesure-webview');

const tenu = () => Object.fromEntries(PAGES.map(p => [p.page, { contenu: p.budget.contenu, blocage: p.budget.blocage }]));

test('un budget tenu ne dit rien ; un dépassement dit la page, la grandeur et l’écart', () => {
    assert.deepEqual(depassements(tenu()), []);
    const r = tenu();
    r['bibliotheque.html'].blocage += 1;
    assert.equal(depassements(r).length, 1);
    assert.match(depassements(r)[0], /^bibliotheque\.html : blocage \d+ ms \(budget \d+\)$/);
});

test('une page absente ou jamais remplie échoue', () => {
    const r = tenu();
    r['chapitre.html'].contenu = null;
    assert.match(depassements(r)[0], /jamais apparu/);
    assert.equal(depassements({}).length, PAGES.length);
});

test('l’arrivée des cartes n’écrit rien dans leur style et n’en anime qu’un écran', () => {
    // Le gel mesuré sur Android 8 (PER-12) venait d'un style relu et réécrit
    // pour chacune des 400 cartes. On compte, sur le vrai module.
    const { JSDOM } = require('jsdom');
    const w = new JSDOM('<main class="manga-grid">' + '<a class="lib2-card"></a>'.repeat(400) + '</main>', { url: 'http://localhost/', runScripts: 'outside-only' }).window;
    let animees = 0; let lues = 0; const vues = [];
    w.matchMedia = () => ({ matches: false });
    w.Element.prototype.animate = function () { animees++; };
    w.Element.prototype.getBoundingClientRect = function () { lues++; return { top: 0 }; };
    w.IntersectionObserver = function (f) { this.observe = (c) => vues.push(c); this.unobserve = () => {}; w.__voir = (l) => f(l.map((target) => ({ target, isIntersecting: true })), this); };
    w.eval(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'motion.js'), 'utf8'));
    if (w.document.readyState === 'loading') w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
    assert.ok(animees > 0 && animees <= 24, animees + ' cartes animées d’emblée');
    assert.ok(lues <= 24, lues + ' positions lues pour 400 cartes');
    assert.equal(vues.length, 400 - animees);
    w.__voir(vues.slice(0, 6));
    assert.equal(w.document.querySelectorAll('[style]').length, 0, 'une carte reste visible quoi qu’il arrive');
});

test('un essai qui n’attend plus rien avant sa fin échoue, au lieu de passer pour réussi', () => {
    const { spawnSync } = require('node:child_process');
    const module = require('node:path').join(__dirname, '..', '..', '..', 'scripts', 'mobile', 'mesure-webview.js');
    const jouer = (suite) => spawnSync(process.execPath, ['-e', `require(${JSON.stringify(module)}).refuserLArretMuet(); (async () => { ${suite} process.exit(0); })();`], { encoding: 'utf8' });
    const muet = jouer('await new Promise(() => {});');
    assert.equal(muet.status, 1);
    assert.match(muet.stderr, /arrêté avant la fin/);
    assert.equal(jouer('').status, 0);
});

test('un WebView qui se tait fait échouer l’attente en le disant, sans arrêter l’essai', { timeout: 15000 }, async () => {
    const http = require('node:http');
    const { createHash } = require('node:crypto');
    const { connecter } = require('../../../scripts/mobile/mesure-webview');
    let accepte = false; const prises = [];
    const serveur = http.createServer((req, res) => res.end(JSON.stringify([{ type: 'page', url: 'http://localhost/', webSocketDebuggerUrl: `ws://127.0.0.1:${port}/page` }])));
    serveur.on('upgrade', (req, prise) => {
        prises.push(prise);
        prise.on('error', () => {});
        if (!accepte) return;   // la connexion s'ouvre et rien ne vient
        const cle = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
        prise.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${cle}\r\n\r\n`);
    });
    await new Promise((ok) => serveur.listen(0, '127.0.0.1', () => ok(null)));
    const port = /** @type {any} */ (serveur.address()).port;
    try {
        await assert.rejects(connecter(port, { connexion: 200 }), /connexion refusée par le WebView : sans réponse/);
        accepte = true;
        const c = await connecter(port, { reponse: 200 });
        await assert.rejects(c.appeler('Page.enable'), /Page\.enable : sans réponse/);
        c.fermer();
    } finally { prises.forEach((p) => p.destroy()); serveur.close(); }
    // Le délai retient Node : sinon l'essai s'arrête avant de pouvoir réessayer.
    const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', '..', '..', 'scripts', 'mobile', 'mesure-webview.js'), 'utf8');
    assert.doesNotMatch(src.slice(src.indexOf('async function connecter')), /unref\(\)/);
});
