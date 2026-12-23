// ============================================================
// lib/oidc.js — se connecter avec le fournisseur d'identité du foyer (CPT-17)
// ------------------------------------------------------------
// Authelia, Authentik, Keycloak, Pocket ID… : qui héberge déjà plusieurs
// services a un seul compte pour tous. OpenID Connect, « authorization code »
// avec PKCE, le seul échange que ces logiciels conseillent encore.
//
// Ce fichier parle au fournisseur et contrôle ce qu'il répond. Savoir quel
// compte Inko ouvrir est l'affaire du contrôleur.
//
// Réglable dans Paramètres (administrateur), ou par OIDC_ISSUER,
// OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, OIDC_NAME et OIDC_CREATE.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const coffre = require('./crypto');
const { hoteLocal, appeler } = require('./copies/commun');

const DUREE = 10 * 60e3;        // le temps de taper son mot de passe chez le fournisseur
const EN_COURS_MAX = 500;
// Une signature par clé publique seulement : « HS256 » laisserait qui connaît
// le secret du client fabriquer des jetons, et « none » n'importe qui.
const ALGOS = ['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512'];

/** Un refus dont la phrase est écrite pour être lue. */
class Refus extends Error { constructor(message, statut = 400) { super(message); this.statut = statut; } }

// ── Réglages ─────────────────────────────────────────────────
const fichier = () => path.join(require('./dossiers').dossierDonnees('reglages', 'INKO_REGLAGES_DIR'), 'oidc.json');
let reglages;

function emetteurPropre(brut) {
    let u;
    try { u = new URL(String(brut || '').trim()); } catch (e) { throw new Refus('Adresse invalide : elle commence par https://'); }
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && hoteLocal(u.hostname))) throw new Refus('Adresse en https:// requise, sauf sur ton réseau.');
    if (u.username || u.password || u.search || u.hash) throw new Refus('Donne l’adresse du fournisseur seule.');
    // On colle souvent l'adresse du document de découverte : c'est la même chose.
    return u.href.replace(/\/\.well-known\/openid-configuration$/, '/').replace(/\/+$/, '');
}

function config() {
    const e = process.env;
    if (e.OIDC_ISSUER) {
        return { emetteur: e.OIDC_ISSUER.trim().replace(/\/+$/, ''), client: (e.OIDC_CLIENT_ID || '').trim(), secret: e.OIDC_CLIENT_SECRET || '', nom: (e.OIDC_NAME || '').trim(), creer: e.OIDC_CREATE !== '0', parEnv: true };
    }
    if (reglages === undefined) {
        try { reglages = JSON.parse(fs.readFileSync(fichier(), 'utf8')); } catch (err) { reglages = null; }
    }
    return reglages && reglages.emetteur ? { ...reglages, secret: coffre.decrypt(reglages.secret) || '', parEnv: false } : null;
}

const nomDe = (c) => c.nom || new URL(c.emetteur).hostname;

/** Ce que l'administrateur relit : tout, sauf le secret. */
function etat() {
    const c = config();
    return c ? { actif: true, emetteur: c.emetteur, client: c.client, nom: c.nom, creer: c.creer, secret: !!c.secret, parEnv: c.parEnv } : { actif: false, creer: true };
}

function ecrire(r) {
    const f = fichier();
    if (!r) fs.rmSync(f, { force: true });
    else {
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f + '.tmp', JSON.stringify(r, null, 2), { mode: 0o600 });
        fs.renameSync(f + '.tmp', f);
    }
    reglages = r;
    oublierDecouverte();
}
const refuserSiVariable = () => { if (process.env.OIDC_ISSUER) throw new Refus('Réglé par la variable OIDC_ISSUER du serveur.', 409); };

/** Le fournisseur est interrogé avant d'enregistrer : une faute de frappe se voit tout de suite. */
async function enregistrer({ emetteur, client, secret, nom, creer }) {
    refuserSiVariable();
    const avant = config();
    const propre = emetteurPropre(emetteur), id = String(client || '').trim();
    if (!id) throw new Refus('Identifiant du client requis.');
    // Vide = inchangé, mais seulement chez le même fournisseur.
    const garde = !secret && avant && avant.emetteur === propre && avant.client === id ? avant.secret : String(secret || '');
    const neuf = { emetteur: propre, client: id, secret: coffre.encrypt(garde), nom: String(nom || '').trim().slice(0, 40), creer: creer !== false };
    await decouvrir({ ...neuf, secret: garde }, { frais: true });
    ecrire(neuf);
}
function oublier() { refuserSiVariable(); ecrire(null); }

// ── Le fournisseur ───────────────────────────────────────────
let decouverte = null, cles = null;
function oublierDecouverte() { decouverte = cles = null; }

async function demander(options, quoi) {
    let r;
    try { r = await appeler({ timeout: 10_000, signal: AbortSignal.timeout(15_000), maxContentLength: 1024 * 1024, headers: { Accept: 'application/json' }, ...options }); }
    catch (e) { throw new Refus(`Le fournisseur d’identité ne répond pas (${e.code || 'réseau'}).`, 502); }
    if (r.status === 200 && r.data && typeof r.data === 'object') return r.data;
    const err = new Refus(`${quoi} : le fournisseur d’identité a répondu ${r.status}.`, 502);
    err.motif = r.data && typeof r.data.error === 'string' ? r.data.error.slice(0, 60) : '';
    throw err;
}

async function decouvrir(c, { frais = false } = {}) {
    if (!frais && decouverte && decouverte.pour === c.emetteur && Date.now() - decouverte.le < 3600e3) return decouverte.doc;
    const doc = await demander({ method: 'GET', url: c.emetteur + '/.well-known/openid-configuration' }, 'Adresse à vérifier');
    // Un document qui se dit d'un autre émetteur ferait accepter ses jetons.
    if (String(doc.issuer || '').replace(/\/+$/, '') !== c.emetteur) throw new Refus(`Ce fournisseur se nomme autrement : ${String(doc.issuer || '(rien)').slice(0, 200)}. Donne cette adresse-là.`, 502);
    for (const cle of ['authorization_endpoint', 'token_endpoint', 'jwks_uri']) {
        let u; try { u = new URL(doc[cle]); } catch (e) { throw new Refus('Ce fournisseur ne propose pas la connexion attendue.', 502); }
        if (u.protocol !== 'https:' && !(u.protocol === 'http:' && hoteLocal(u.hostname))) throw new Refus('Ce fournisseur donne des adresses sans https.', 502);
    }
    if (Array.isArray(doc.response_types_supported) && !doc.response_types_supported.includes('code')) throw new Refus('Ce fournisseur ne propose pas la connexion attendue.', 502);
    decouverte = { pour: c.emetteur, le: Date.now(), doc };
    return doc;
}

async function clePublique(doc, entete) {
    const chercher = () => (cles.liste || []).filter((k) => k && k.kty !== 'oct' && (!k.use || k.use === 'sig') && (!entete.kid || k.kid === entete.kid) && (entete.alg.startsWith('ES') ? k.kty === 'EC' : k.kty === 'RSA'));
    const lire = async () => { cles = { uri: doc.jwks_uri, le: Date.now(), liste: (await demander({ method: 'GET', url: doc.jwks_uri }, 'Clés illisibles')).keys }; };
    if (!cles || cles.uri !== doc.jwks_uri) await lire();
    // Clé inconnue : le fournisseur en a peut-être changé. Pas plus d'une fois par minute.
    if (!chercher().length && Date.now() - cles.le > (module.exports._internes.reprise)) await lire();
    const [k] = chercher();
    if (!k) throw new Refus('La réponse du fournisseur n’a pas pu être vérifiée.', 502);
    return crypto.createPublicKey({ key: k, format: 'jwk' });
}

/** Contrôle un jeton d'identité et rend ce qu'il dit. Lève un Refus. */
async function verifierJeton(c, doc, jeton, nonce) {
    const non = () => new Refus('La réponse du fournisseur n’a pas pu être vérifiée.', 502);
    const lu = jwt.decode(String(jeton || ''), { complete: true });
    if (!lu || !ALGOS.includes(lu.header.alg)) throw non();
    const cle = await clePublique(doc, lu.header);
    let p;
    try { p = jwt.verify(jeton, cle, { algorithms: [lu.header.alg], issuer: doc.issuer, audience: c.client, clockTolerance: 60 }); }
    catch (e) { console.warn('[oidc] jeton refusé :', e.message); throw non(); }
    // Le « nonce » lie le jeton à CE départ ; `azp`, à cette application.
    if (!p.exp || p.nonce !== nonce || !p.sub || typeof p.sub !== 'string' || p.sub.length > 191) throw non();
    if ((Array.isArray(p.aud) && p.aud.length > 1 && !p.azp) || (p.azp && p.azp !== c.client)) throw non();
    return p;
}

// ── Un départ, un retour ─────────────────────────────────────
const enCours = new Map();
const alea = (n = 32) => crypto.randomBytes(n).toString('base64url');
const pareils = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function lireDepart(id) {
    const d = enCours.get(String(id || ''));
    if (d && d.expire < Date.now()) { enCours.delete(id); return null; }
    return d || null;
}

/**
 * Prépare un départ vers le fournisseur.
 * @param {{origine: string, retour?: string, userId?: number|null}} o `userId` : relier ce compte, au lieu de se connecter
 * @returns {Promise<{id: string, url: string}>} `id` va dans un cookie : seul ce navigateur pourra finir
 */
async function partir({ origine, retour = '', userId = null }) {
    const c = config();
    if (!c || !c.client) throw new Refus('Aucun fournisseur d’identité réglé sur ce hub.', 404);
    let o; try { o = new URL(origine); } catch (e) { throw new Refus('Ouvre cette page depuis ton navigateur.'); }
    if (!/^https?:$/.test(o.protocol)) throw new Refus('Ouvre cette page depuis ton navigateur.');
    const doc = await decouvrir(c);
    const id = alea(), verificateur = alea(48);
    const d = { etat: alea(), nonce: alea(), verificateur, redirection: o.origin + '/api/auth/oidc/retour', retour: String(retour).slice(0, 300), userId, expire: Date.now() + DUREE };
    for (const [k, v] of enCours) if (v.expire < Date.now() || enCours.size >= EN_COURS_MAX) enCours.delete(k); else break;
    enCours.set(id, d);
    const u = new URL(doc.authorization_endpoint);
    for (const [k, v] of Object.entries({
        response_type: 'code', client_id: c.client, redirect_uri: d.redirection, scope: 'openid profile email', state: d.etat, nonce: d.nonce,
        code_challenge: crypto.createHash('sha256').update(verificateur).digest('base64url'), code_challenge_method: 'S256',
    })) u.searchParams.set(k, v);
    return { id, url: u.href };
}

/** Échange le code du retour contre une identité vérifiée. */
async function identite(d, { code, state, error }) {
    // L'état ne sert qu'une fois, bon ou mauvais.
    const attendu = d.etat; d.etat = null;
    if (!attendu || !pareils(attendu, state)) throw new Refus('Cette connexion n’est pas partie d’ici. Recommence.');
    if (error) throw new Refus(error === 'access_denied' ? 'Le fournisseur d’identité a refusé l’accès à Inko pour ce compte.' : `Le fournisseur d’identité a refusé (${String(error).replace(/[^\w.-]/g, '').slice(0, 60)}).`, 403);
    const c = config();
    if (!c) throw new Refus('Aucun fournisseur d’identité réglé sur ce hub.', 404);
    const doc = await decouvrir(c);
    const corps = new URLSearchParams({ grant_type: 'authorization_code', code: String(code || ''), redirect_uri: d.redirection, code_verifier: d.verificateur });
    const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
    // Le mode « basic » est celui par défaut de la norme.
    const modes = Array.isArray(doc.token_endpoint_auth_methods_supported) ? doc.token_endpoint_auth_methods_supported : ['client_secret_basic'];
    if (!c.secret) corps.set('client_id', c.client);
    else if (modes.includes('client_secret_basic')) headers.Authorization = 'Basic ' + Buffer.from(`${encodeURIComponent(c.client)}:${encodeURIComponent(c.secret)}`).toString('base64');
    else { corps.set('client_id', c.client); corps.set('client_secret', c.secret); }
    let r;
    try { r = await demander({ method: 'POST', url: doc.token_endpoint, data: corps.toString(), headers }, 'Connexion refusée'); } catch (e) {
        if (e.motif) console.warn('[oidc] échange refusé :', e.motif);
        if (e.motif === 'invalid_client' || e.motif === 'unauthorized_client') throw new Refus('Le fournisseur d’identité ne reconnaît pas ce hub : l’identifiant ou le secret du client est à corriger dans Paramètres.', 502);
        throw e;
    }
    const jeton = await verifierJeton(c, doc, r.id_token, d.nonce);
    let infos = jeton;
    // Authelia ne met plus l'adresse dans le jeton : elle se demande à part.
    if ((!jeton.email || !jeton.preferred_username) && doc.userinfo_endpoint && r.access_token) {
        try {
            const i = await demander({ method: 'GET', url: doc.userinfo_endpoint, headers: { Authorization: 'Bearer ' + r.access_token, Accept: 'application/json' } }, 'Profil illisible');
            if (i.sub === jeton.sub) infos = { ...i, ...jeton };
        } catch (e) { /* le jeton suffit peut-être */ }
    }
    const texte = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
    return {
        emetteur: c.emetteur, sujet: jeton.sub, creer: c.creer, fournisseur: nomDe(c),
        email: texte(infos.email, 191).toLowerCase(), emailVerifie: infos.email_verified === true || infos.email_verified === 'true',
        nom: texte(infos.preferred_username, 64) || texte(infos.name, 64) || texte(infos.email, 191).split('@')[0],
    };
}

module.exports = {
    Refus, config, etat, nomDe, enregistrer, oublier, partir, identite, lireDepart, finir: (id) => enCours.delete(id),
    _internes: { verifierJeton, emetteurPropre, enCours, oublierDecouverte, reprise: 60e3, relire: () => { reglages = undefined; oublierDecouverte(); } },
};
