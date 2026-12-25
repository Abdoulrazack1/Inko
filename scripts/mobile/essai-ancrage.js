#!/usr/bin/env node
// ============================================================
// essai-ancrage.js — le téléphone reconnaît-il son hub en https, et lui seul ? (CNF-10)
// ------------------------------------------------------------
//   node scripts/mobile/essai-ancrage.js  (émulateur démarré, APK de debug)
//
// Le vrai module du hub (server/lib/tls-local.js) sert ici un faux hub. Deux
// chemins sont essayés, parce qu'Android les juge séparément : les appels de
// l'API, faits par l'application, et les images, demandées par la WebView.
// ============================================================
'use strict';

const crypto = require('crypto');
const http = require('http');
const { PAQUET, adb, essayer, dormir, pid, jusqua, ouvrir } = require('./emulateur-gestes');
const { brancher, empreinte } = require('../../server/lib/tls-local');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

// ── Dans la page. Syntaxe de 2017. ──────────────────────────
function pret() { return !!(window.INKO_NATIF && window.INKO_NATIF.saitAncrer && window.INKO_NATIF.saitAncrer()); }
function demander(base, cle, hote) {
    window.__vu = null;
    const image = () => new Promise((ok) => { const i = new Image(); i.onload = () => ok(true); i.onerror = () => ok(false); i.src = base + '/i.png?' + Math.random(); });
    const api = () => fetch(base + '/api/health', { cache: 'no-store' }).then((r) => r.json()).then((j) => j.ok === true, () => false);
    // `undefined` ne traverse pas le pont : '' veut dire « ne touche pas à la clé ».
    (cle === '' ? Promise.resolve() : window.INKO_NATIF.ancrer(cle, hote))
        .then(() => Promise.all([api(), image()]))
        .then((r) => { window.__vu = { api: r[0], image: r[1] }; }, (e) => { window.__vu = { erreur: String(e && e.message) }; });
    return true;
}

async function essai() {
    const cle = () => crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey;
    const secret = cle(), bonne = empreinte(secret), fausse = empreinte(cle());
    const serveur = http.createServer((req, res) => {
        const image = req.url.startsWith('/i.png');
        res.writeHead(200, { 'content-type': image ? 'image/png' : 'application/json', 'access-control-allow-origin': '*' });
        res.end(image ? PNG : JSON.stringify({ ok: !!(/** @type {any} */ (req.socket)).encrypted }));
    });
    await new Promise((ok) => serveur.listen(0, '0.0.0.0', () => ok(null)));
    await brancher(serveur, secret);
    const { port } = /** @type {import('net').AddressInfo} */ (serveur.address());
    const hub = 'https://10.0.2.2:' + port, ailleurs = 'https://127.0.0.1:' + port;
    adb('reverse', 'tcp:' + port, 'tcp:' + port);

    let c = await ouvrir('/aide.html', pret), rates = 0;
    const verifier = async (quoi, attendu, ...args) => {
        await c.evaluer(demander, ...args);
        const r = await jusqua(() => c.evaluer(() => window.__vu), quoi, 30000);
        const bon = r.api === attendu && r.image === attendu;
        if (!bon) rates++;
        console.log((bon ? '✔ ' : '✖ ') + quoi + ' : ' + JSON.stringify(r));
    };
    try {
        await verifier('sans clé, le certificat du hub est refusé', false, hub, null, null);
        await verifier('avec la clé d’un autre, refusé aussi', false, hub, fausse, '10.0.2.2');
        await verifier('la bonne clé ne vaut pas à une autre adresse', false, ailleurs, bonne, '10.0.2.2');
        await verifier('avec sa clé, le hub est reconnu', true, hub, bonne, '10.0.2.2');
        c.fermer();
        const p = pid();
        essayer('shell', 'input', 'keyevent', 'KEYCODE_HOME');
        await dormir(1500);
        essayer('shell', 'run-as', PAQUET, 'kill', '-9', p);
        await jusqua(() => pid() !== p, 'le processus tué', 10000);
        c = await ouvrir('/aide.html', pret);
        await verifier('application rouverte, le hub est toujours reconnu', true, hub, '', null);
    } finally {
        await c.evaluer(() => { window.INKO_NATIF.ancrer(null); return true; });
        essayer('reverse', '--remove', 'tcp:' + port);
        c.fermer();
        serveur.closeAllConnections();
        serveur.close();
    }
    if (rates) throw new Error(rates + ' vérification(s) en échec');
}

essai().then(() => process.exit(0), (e) => { console.error('::error::HTTPS du hub : ' + e.message); process.exit(1); });
