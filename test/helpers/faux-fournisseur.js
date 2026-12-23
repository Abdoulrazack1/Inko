// Un petit fournisseur d'identité OpenID Connect, pour les essais (CPT-17). Il
// applique la norme : PKCE, code à usage unique, secret du client, jeton signé.
'use strict';
const http = require('http');
const crypto = require('crypto');

const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');

/**
 * @param {{client?: string, secret?: string, profil?: object}} [o]
 * `f.profil` : qui se connecte ; `f.triche` : { jeton, entete, cle, signer } modifie la réponse.
 */
async function fauxFournisseur({ client = 'inko', secret = 'secret-d-essai', profil } = {}) {
    const paire = () => { const p = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }); return { ...p, kid: crypto.randomBytes(6).toString('hex') }; };
    const f = { cle: paire(), client, secret, recus: [], triche: {}, connexion: false, dansLeJeton: false, profil: profil || { sub: 'u-1', email: 'ines@exemple.test', email_verified: true, preferred_username: 'Inès' } };
    const codes = new Map(), acces = new Map();
    const serveur = http.createServer((req, res) => {
        const u = new URL(req.url, f.emetteur), morceaux = [];
        const json = (s, o) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
        req.on('data', (d) => morceaux.push(d)).on('end', () => {
            f.recus.push(`${req.method} ${u.pathname}`);
            const corps = new URLSearchParams(Buffer.concat(morceaux).toString());
            if (u.pathname === '/.well-known/openid-configuration') {
                return json(200, { issuer: f.triche.emetteur || f.emetteur, authorization_endpoint: f.emetteur + '/entrer', token_endpoint: f.emetteur + '/jeton', userinfo_endpoint: f.emetteur + '/profil', jwks_uri: f.emetteur + '/cles', response_types_supported: ['code'], token_endpoint_auth_methods_supported: ['client_secret_basic'] });
            }
            if (u.pathname === '/cles') return json(200, { keys: [{ ...f.cle.publicKey.export({ format: 'jwk' }), kid: f.cle.kid, use: 'sig', alg: 'RS256' }] });
            if (u.pathname === '/entrer') {
                const q = Object.fromEntries(u.searchParams);
                // Une vraie page, si on le demande : le navigateur y clique.
                if (f.connexion && !q.ok) {
                    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
                    return res.end(`<!doctype html><title>Fournisseur d’essai</title><a href="${(u.href + '&ok=1').replace(/&/g, '&amp;')}">Autoriser Inko</a>`);
                }
                const retour = new URL(q.redirect_uri);
                retour.searchParams.set('state', q.state);
                if (f.refuse) retour.searchParams.set('error', 'access_denied');
                else { const code = crypto.randomBytes(12).toString('hex'); codes.set(code, q); retour.searchParams.set('code', code); }
                res.writeHead(302, { Location: retour.href });
                return res.end();
            }
            if (u.pathname === '/jeton') {
                const q = codes.get(corps.get('code')); codes.delete(corps.get('code'));
                if (req.headers.authorization !== 'Basic ' + Buffer.from(`${f.client}:${f.secret}`).toString('base64')) return json(401, { error: 'invalid_client' });
                const defi = crypto.createHash('sha256').update(corps.get('code_verifier') || '').digest('base64url');
                if (!q || q.code_challenge !== defi || q.code_challenge_method !== 'S256' || q.redirect_uri !== corps.get('redirect_uri') || q.client_id !== f.client) return json(400, { error: 'invalid_grant' });
                const s = Math.floor(Date.now() / 1000), jeton = crypto.randomBytes(12).toString('hex');
                acces.set(jeton, f.profil);
                const dit = { iss: f.emetteur, aud: f.client, exp: s + 300, iat: s, nonce: q.nonce, ...(f.dansLeJeton ? f.profil : { sub: f.profil.sub }), ...f.triche.jeton };
                const tete = { typ: 'JWT', alg: 'RS256', kid: f.cle.kid, ...f.triche.entete }, a = `${b64(tete)}.${b64(dit)}`;
                const signature = f.triche.signer ? f.triche.signer(a) : crypto.sign('sha256', Buffer.from(a), (f.triche.cle || f.cle).privateKey).toString('base64url');
                return json(200, { access_token: jeton, token_type: 'Bearer', id_token: `${a}.${signature}` });
            }
            if (u.pathname === '/profil') { const p = acces.get((req.headers.authorization || '').slice(7)); return p ? json(200, { ...p, ...f.triche.profil }) : json(401, {}); }
            return json(404, {});
        });
    });
    await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
    f.emetteur = `http://127.0.0.1:${/** @type {any} */ (serveur.address()).port}`;
    f.nouvelleCle = () => { f.cle = paire(); };
    f.autreCle = paire;
    f.fermer = () => new Promise((ok) => { serveur.closeAllConnections?.(); serveur.close(ok); });
    return f;
}
module.exports = { fauxFournisseur };
