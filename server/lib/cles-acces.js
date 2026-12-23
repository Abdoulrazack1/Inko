// ============================================================
// lib/cles-acces.js — les clés d'accès (WebAuthn, CPT-13)
// ------------------------------------------------------------
// L'appareil garde une clé privée et n'en donne jamais que la moitié publique.
// À la connexion, il signe un défi tiré au sort par le hub, après avoir reconnu
// la personne (empreinte, visage, code de l'appareil).
//
// Ce module ne fait que vérifier : ni base, ni réseau, ni dépendance. La clé
// publique arrive au format SPKI, que le navigateur sait donner lui-même
// (`getPublicKey()`), ce qui évite d'embarquer un lecteur CBOR.
//
// Ce qui protège de l'hameçonnage : le navigateur écrit l'adresse de la page
// dans ce qu'il fait signer, et l'appareil signe l'empreinte du domaine. Une
// clé créée pour ce hub ne répond à aucun autre domaine.
// ============================================================
'use strict';
const crypto = require('crypto');
const BoundedCache = require('./bounded-cache');

const DUREE_DEFI = 5 * 60 * 1000;
const ALGOS = { '-7': 'ec', '-257': 'rsa' };   // ES256, RS256 : ce que tous les appareils savent faire
const MAX_PAR_COMPTE = 20;

// Le gestionnaire qui garde la clé se reconnaît à son AAGUID. Rien ne le
// prouve : il ne sert qu'à nommer la clé dans la liste.
const GESTIONNAIRES = {
    'fbfc3007-154e-4ecc-8c0b-6e020557d7bd': 'Trousseau iCloud',
    'ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4': 'Gestionnaire de mots de passe de Google',
    'bada5566-a7aa-401f-bd96-45619a55120d': '1Password',
    '08987058-cadc-4b81-b6e1-30de50dcbe96': 'Windows Hello',
};

// Défis en attente : { usage, userId }. Chacun sert une fois.
const defis = new BoundedCache({ max: 2000, ttl: DUREE_DEFI });

function nouveauDefi(usage, userId = null) {
    const d = crypto.randomBytes(32).toString('base64url');
    defis.set(d, { usage, userId });
    return d;
}
function consommerDefi(defi, usage, userId = null) {
    const d = defis.get(String(defi || ''));
    if (!d) return false;
    defis.map.delete(defi);
    return d.usage === usage && d.userId === userId;
}

class Refus extends Error {}
const refuser = (raison) => { throw new Refus(raison); };

const octets = (s) => Buffer.from(String(s || ''), 'base64url');
const sha256 = (b) => crypto.createHash('sha256').update(b).digest();
const estIp = (h) => /^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[');

/**
 * L'adresse d'une page qui peut porter des clés d'accès : https, ou localhost ;
 * jamais une adresse IP. Rend le nom d'hôte, ou null.
 */
function domaine(origine) {
    try {
        const u = new URL(origine);
        if (estIp(u.hostname)) return null;
        if (u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname.endsWith('.localhost')))) return u.hostname;
    } catch (e) { /* adresse illisible */ }
    return null;
}

/** Lit ce que le navigateur a fait signer, et contrôle qu'il s'agit bien de `type`. */
function lireClient(clientDataJSON, type) {
    const brut = octets(clientDataJSON);
    let c;
    try { c = JSON.parse(brut.toString('utf8')); } catch (e) { refuser('données illisibles'); }
    if (!c || c.type !== type) refuser('type inattendu');
    if (c.crossOrigin === true) refuser('page intégrée dans un autre site');
    const hote = domaine(c.origin);
    if (!hote) refuser('adresse sans clés d’accès possibles');
    return { defi: String(c.challenge || ''), origine: String(c.origin), hote, empreinte: sha256(brut) };
}

/** Les données de l'authentificateur : domaine, drapeaux, compteur et, à la création, l'identifiant. */
function lireAuthentificateur(authenticatorData) {
    const a = octets(authenticatorData);
    if (a.length < 37) refuser('données de l’appareil trop courtes');
    const drapeaux = a[32];
    const r = {
        brut: a, rp: a.subarray(0, 32), compteur: a.readUInt32BE(33),
        present: !!(drapeaux & 0x01), verifie: !!(drapeaux & 0x04), synchronisee: !!(drapeaux & 0x10),
        aaguid: null, id: null,
    };
    if (drapeaux & 0x40) {
        if (a.length < 55) refuser('clé absente des données de l’appareil');
        const h = a.subarray(37, 53).toString('hex');
        r.aaguid = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
        r.id = a.subarray(55, 55 + a.readUInt16BE(53)).toString('base64url');
    }
    return r;
}

function controlerAppareil(auth, hote) {
    if (!crypto.timingSafeEqual(auth.rp, sha256(Buffer.from(hote)))) refuser('clé d’un autre domaine');
    // La clé remplace le mot de passe ET le second facteur : l'appareil doit
    // avoir reconnu la personne, pas seulement senti un toucher.
    if (!auth.present || !auth.verifie) refuser('personne non reconnue par l’appareil');
}

function lireClePublique(spki, algo) {
    let k;
    try { k = crypto.createPublicKey({ key: octets(spki), format: 'der', type: 'spki' }); } catch (e) { refuser('clé publique illisible'); }
    const attendu = ALGOS[String(algo)];
    if (!attendu || k.asymmetricKeyType !== attendu) refuser('algorithme non pris en charge');
    if (attendu === 'ec' && k.asymmetricKeyDetails.namedCurve !== 'prime256v1') refuser('courbe non prise en charge');
    if (attendu === 'rsa' && k.asymmetricKeyDetails.modulusLength < 2048) refuser('clé trop courte');
    return k;
}

/**
 * Une clé qu'on vient de créer. Lève `Refus`, ou rend la ligne à garder.
 * @param {{ id: string, clientDataJSON: string, authenticatorData: string, clePublique: string, algorithme: number }} r
 */
function verifierCreation(r, { userId, origine }) {
    const c = lireClient(r.clientDataJSON, 'webauthn.create');
    if (origine && c.origine !== origine) refuser('la clé vient d’une autre page');
    if (!consommerDefi(c.defi, 'creer', userId)) refuser('défi inconnu ou expiré');
    const a = lireAuthentificateur(r.authenticatorData);
    controlerAppareil(a, c.hote);
    if (!a.id || a.id !== r.id) refuser('identifiant de clé inattendu');
    lireClePublique(r.clePublique, r.algorithme);
    return { id: a.id, domaine: c.hote, compteur: a.compteur, synchronisee: a.synchronisee, gestionnaire: GESTIONNAIRES[a.aaguid] || null };
}

/**
 * Une connexion : `cle` est la ligne gardée. Lève `Refus`, ou rend le nouveau compteur.
 */
function verifierConnexion(r, cle) {
    const c = lireClient(r.clientDataJSON, 'webauthn.get');
    if (!consommerDefi(c.defi, 'entrer')) refuser('défi inconnu ou expiré');
    if (c.hote !== cle.domaine) refuser('la clé vient d’une autre adresse');
    const a = lireAuthentificateur(r.authenticatorData);
    controlerAppareil(a, cle.domaine);
    const ok = crypto.verify('sha256', Buffer.concat([a.brut, c.empreinte]), lireClePublique(cle.cle_publique, cle.algorithme), octets(r.signature));
    if (!ok) refuser('signature fausse');
    // Un compteur qui recule trahit une copie. Les clés synchronisées le
    // laissent à zéro : il n'y a alors rien à comparer.
    const avant = Number(cle.compteur) || 0;
    if ((avant || a.compteur) && a.compteur <= avant) refuser('compteur en arrière : clé peut-être copiée');
    return { compteur: a.compteur };
}

module.exports = { nouveauDefi, verifierCreation, verifierConnexion, domaine, Refus, DUREE_DEFI, MAX_PAR_COMPTE, ALGOS };
