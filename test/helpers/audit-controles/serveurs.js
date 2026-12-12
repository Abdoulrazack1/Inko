// serveurs.js — le paquet mobile servi à plat, et le hub dont on rend les réglages
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');

const PAQUET = path.join(__dirname, '..', '..', '..', 'mobile', 'www');
const PORT = 8612;

const TYPES = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
    '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};
/**
 * Sert le paquet mobile.
 *
 * Le port est CHERCHE, pas impose : un audit interrompu laisse son serveur en
 * vie quelques secondes, et le suivant echouait alors sur EADDRINUSE — sans
 * rien auditer, pour une raison qui n'a rien a voir avec l'application. On
 * essaie les ports suivants plutot que d'abandonner.
 */
function servir(port = PORT, restants = 12) {
    return new Promise((ok, ko) => {
        const s = http.createServer((q, r) => {
            let rel = decodeURIComponent(q.url.split('?')[0]);
            if (rel === '/') rel = '/accueil.html';
            const f = path.resolve(path.join(PAQUET, rel));
            if (!f.startsWith(path.resolve(PAQUET))) { r.writeHead(403); return r.end(); }
            try {
                const c = fs.readFileSync(f);
                r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
                r.end(c);
            } catch (e) { r.writeHead(404); r.end('absent'); }
        });
        s.on('error', (e) => {
            if (e.code === 'EADDRINUSE' && restants > 0) {
                console.log(`  port ${port} occupé — essai sur ${port + 1}`);
                servir(port + 1, restants - 1).then(ok, ko);
            } else ko(e);
        });
        s.listen(port, () => { ok({ base: 'http://127.0.0.1:' + port, fermer: () => new Promise((fin) => s.close(fin)) }); });
    });
}

/** Le hub de developpement repond-il ? Sinon la seconde passe est sautee. */
async function hubJoignable(base) {
    return new Promise((ok) => {
        const q = http.get(base + '/api/health', (r) => { r.resume(); ok(r.statusCode < 500); });
        q.on('error', () => ok(false));
        q.setTimeout(2500, () => { q.destroy(); ok(false); });
    });
}

// ── Rendre ses réglages à l'utilisateur ─────────────────────
//
// La passe « hub » se connecte au VRAI compte, et le `DESTRUCTIF` ne la
// protège que des libellés qui annoncent une perte. Il ne dit rien des
// contrôles qui ENREGISTRENT : cliquer « Double », « Sombre » ou une pastille
// de couleur appelle `savePref`, donc `PUT /me/settings` — l'audit repartait
// en laissant à l'utilisateur un mode de lecture, un thème et une couleur
// d'accent qu'il n'avait pas choisis.
//
// C'est aussi ce qui rendait la mesure fausse. Un segment déjà actif ne change
// rien quand on le reclique : la deuxième exécution déclarait « Double »
// INERTE parce que la PREMIÈRE l'avait mis là. Un rapport qui décrit les
// traces de son propre passage.
//
// On relève donc les réglages avant, on les repose après. Les clés créées par
// l'audit sont remises à `null` : `JSON_MERGE_PATCH` les efface, là où une
// simple réécriture les aurait laissées.
async function ouvrirSession(browser, base) {
    const ctx = await browser.newContext({ baseURL: base });
    const r = await ctx.request.post('/api/auth/local').catch(() => null);
    if (!r || !r.ok()) { await ctx.close(); return null; }
    return ctx;
}

async function lireReglages(browser, base) {
    const ctx = await ouvrirSession(browser, base);
    if (!ctx) return null;
    try {
        const r = await ctx.request.get('/api/me/settings');
        return r.ok() ? await r.json() : null;
    } catch (e) { return null; } finally { await ctx.close(); }
}

async function rendreReglages(browser, base, avant) {
    if (!avant) return false;
    const ctx = await ouvrirSession(browser, base);
    if (!ctx) return false;
    try {
        const apres = await ctx.request.get('/api/me/settings')
            .then((r) => (r.ok() ? r.json() : {})).catch(() => ({}));
        const patch = { ...avant };
        for (const k of Object.keys(apres || {})) if (!(k in avant)) patch[k] = null;
        const r = await ctx.request.put('/api/me/settings', { data: patch });
        return r.ok();
    } catch (e) { return false; } finally { await ctx.close(); }
}

module.exports = { PAQUET, servir, hubJoignable, lireReglages, rendreReglages };
