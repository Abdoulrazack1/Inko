// ============================================================
// sauvegarde-webdav.js — FEA-05 : une copie chiffrée sur un WebDAV (Nextcloud…)
// ------------------------------------------------------------
// BACKUP_COPIE_DIR couvre les dossiers montés ; ici, aucun montage ni client de
// synchronisation : l'adresse, le compte, et c'est tout. Réglable depuis
// Paramètres (administrateur) ou par BACKUP_WEBDAV_URL / _USER / _PASSWORD.
//
// LA PHRASE EST CHOISIE PAR L'UTILISATEUR. Dans l'app installée, la clé des
// sauvegardes locales est tirée au sort et vit sur le disque… que cette copie
// doit remplacer s'il meurt. Chiffrer avec elle donnerait des copies
// illisibles le jour où on en a besoin.
//
// Le mot de passe part en Basic : https exigé, sauf vers la machine ou le
// réseau local. Aucune redirection n'est suivie — elle emmènerait
// l'identifiant ailleurs.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const net = require('net');
const axios = require('axios');
const coffre = require('./crypto');

const DOSSIER = require('./dossiers').dossierSauvegardes();   // survit à la recréation d'un conteneur
const FICHIER = path.join(DOSSIER, 'webdav.json');
const NOM = /^inko-(backup|avant)-[A-Za-z0-9-]+\.json\.enc$/;
const PHRASE_MIN = 12;
let dernier = null;

const erreur = (message, status = 400) => Object.assign(new Error(message), { status });

function hoteLocal(hote) {
    const h = hote.replace(/^\[|\]$/g, '').toLowerCase();
    if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local')) return true;
    if (net.isIPv4(h)) return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h);
    return net.isIPv6(h) && (h === '::1' || /^f[cd]/.test(h));
}

/** L'adresse du dossier, terminée par « / », ou une erreur qui dit quoi corriger. */
function normaliser(brut) {
    let u;
    try { u = new URL(String(brut || '').trim()); } catch (e) { throw erreur('Adresse invalide : elle commence par https://'); }
    if (u.username || u.password) throw erreur('Mets l’identifiant et le mot de passe dans leurs champs, pas dans l’adresse.');
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && hoteLocal(u.hostname))) {
        throw erreur('Adresse en https:// requise : ton mot de passe voyagerait en clair.');
    }
    u.search = ''; u.hash = '';
    if (!u.pathname.endsWith('/')) u.pathname += '/';
    return u.href;
}

function config() {
    if (process.env.BACKUP_WEBDAV_URL) {
        return {
            url: process.env.BACKUP_WEBDAV_URL, utilisateur: process.env.BACKUP_WEBDAV_USER || '',
            motDePasse: process.env.BACKUP_WEBDAV_PASSWORD || '', phrase: process.env.BACKUP_PASSPHRASE || '', parEnv: true,
        };
    }
    try {
        const j = JSON.parse(fs.readFileSync(FICHIER, 'utf8'));
        if (!j.url) return null;
        return { url: j.url, utilisateur: j.utilisateur || '', motDePasse: coffre.decrypt(j.motDePasse) || '', phrase: coffre.decrypt(j.phrase) || '', parEnv: false };
    } catch (e) { return null; }
}

function enregistrer({ url, utilisateur, motDePasse, phrase }) {
    if (process.env.BACKUP_WEBDAV_URL) throw erreur('Réglé par la variable BACKUP_WEBDAV_URL du serveur.', 409);
    const avant = config();
    const propre = normaliser(url);
    const compte = String(utilisateur || '').trim();
    // Champ laissé vide = inchangé, mais seulement vers le MÊME compte : sinon
    // changer l'adresse enverrait le mot de passe enregistré à un autre serveur.
    const meme = avant && avant.url === propre && avant.utilisateur === compte;
    const passe = motDePasse ? String(motDePasse) : (meme ? avant.motDePasse : '');
    const cle = phrase ? String(phrase) : (avant ? avant.phrase : '');
    if (compte && !passe) throw erreur('Mot de passe requis.');
    if (cle.length < PHRASE_MIN) throw erreur(`Phrase secrète trop courte : ${PHRASE_MIN} caractères au moins.`);
    fs.mkdirSync(DOSSIER, { recursive: true });
    fs.writeFileSync(FICHIER, JSON.stringify({ url: propre, utilisateur: compte, motDePasse: coffre.encrypt(passe), phrase: coffre.encrypt(cle) }), { mode: 0o600 });
    dernier = null;
}

function oublier() {
    if (process.env.BACKUP_WEBDAV_URL) throw erreur('Réglé par la variable BACKUP_WEBDAV_URL du serveur.', 409);
    fs.rmSync(FICHIER, { force: true });
    dernier = null;
}

function appeler(c, method, nom = '', plus = {}) {
    return axios.request({
        method, url: new URL(encodeURIComponent(nom), normaliser(c.url)).href,
        ...(c.utilisateur ? { auth: { username: c.utilisateur, password: c.motDePasse } } : {}),
        maxRedirects: 0, timeout: 120_000, signal: AbortSignal.timeout(180_000),
        maxBodyLength: Infinity, maxContentLength: 256 * 1024 * 1024,
        validateStatus: () => true, ...plus,
        headers: { 'User-Agent': 'Inko', ...(plus.headers || {}) },
    });
}

function exiger(r, permis, geste) {
    if (permis.includes(r.status)) return r;
    if (r.status === 401 || r.status === 403) throw erreur('Identifiant ou mot de passe refusé par le serveur.', 502);
    if (r.status === 404 || r.status === 409) throw erreur('Dossier introuvable à cette adresse.', 502);
    if (r.status === 507) throw erreur('Plus de place sur le serveur distant.', 502);
    if (r.status >= 300 && r.status < 400) throw erreur('L’adresse redirige ailleurs : donne l’adresse WebDAV finale.', 502);
    throw erreur(`${geste} refusé par le serveur (code ${r.status}).`, 502);
}

async function lister(c) {
    const r = exiger(await appeler(c, 'PROPFIND', '', { responseType: 'text', headers: { Depth: '1' } }), [207], 'La lecture du dossier est');
    const noms = new Set();
    for (const m of String(r.data).matchAll(/<(?:[\w-]+:)?href[^>]*>([^<]+)<\//gi)) {
        let nom; try { nom = decodeURIComponent(m[1].trim().split('/').pop()); } catch (e) { continue; }
        if (NOM.test(nom)) noms.add(nom);   // jamais un fichier qui n'est pas à nous
    }
    return [...noms];
}

/** Même rotation que le dossier local, calculée sur la date portée par le nom. */
function enTrop(noms, garder, garderAvant) {
    const jour = (n) => (/\d{4}-\d{2}-\d{2}.*$/.exec(n) || [''])[0];
    const vieux = (prefixe, n) => noms.filter(x => x.startsWith(prefixe)).sort((a, b) => jour(a).localeCompare(jour(b))).slice(0, -n);
    return [...vieux('inko-backup-', garder), ...vieux('inko-avant-', garderAvant)];
}

/** Envoie une sauvegarde. Ne lève jamais : l'échec est retenu et affiché. */
async function copier(nom, json, { chiffrer, garder, garderAvant }) {
    const c = config();
    if (!c) return null;
    const le = new Date().toISOString();
    try {
        if (c.phrase.length < PHRASE_MIN) throw erreur(c.parEnv ? `BACKUP_PASSPHRASE requise (${PHRASE_MIN} caractères au moins).` : 'Réglage illisible : enregistre-le de nouveau.');
        const fichier = nom.replace(/\.json$/, '.json.enc');
        // Le dossier d'abord : 405 = il existe déjà.
        exiger(await appeler(c, 'MKCOL'), [201, 405, 301], 'La création du dossier est');
        exiger(await appeler(c, 'PUT', fichier, { data: chiffrer(json, c.phrase), headers: { 'Content-Type': 'application/octet-stream' } }), [200, 201, 204], 'L’envoi est');
        const noms = await lister(c);
        if (!noms.includes(fichier)) throw erreur('Le fichier envoyé n’apparaît pas dans le dossier distant.', 502);
        for (const n of enTrop(noms, garder, garderAvant)) await appeler(c, 'DELETE', n);
        dernier = { le, ok: true, fichier };
    } catch (e) {
        dernier = { le, ok: false, erreur: e.status ? e.message : `Serveur injoignable (${e.code || 'réseau'}).` };
        console.error('[backup] copie WebDAV impossible :', dernier.erreur);
    }
    return dernier;
}

/** Rapatrie la quotidienne distante la plus récente ; la restauration reste un geste à part. */
async function recuperer() {
    const c = config();
    if (!c) throw erreur('Aucun serveur réglé.', 404);
    let noms, r;
    try {
        noms = (await lister(c)).filter(n => n.startsWith('inko-backup-')).sort();
        if (!noms.length) throw erreur('Aucune sauvegarde Inko dans ce dossier.', 404);
        r = exiger(await appeler(c, 'GET', noms.at(-1), { responseType: 'arraybuffer' }), [200], 'Le téléchargement est');
    } catch (e) { throw e.status ? e : erreur(`Serveur injoignable (${e.code || 'réseau'}).`, 502); }
    const octets = Buffer.from(r.data);
    if (octets.subarray(0, 8).toString('ascii') !== 'INKOENC1') throw erreur('Le fichier distant n’est pas une sauvegarde chiffrée Inko.', 502);
    // Nom à part : ne jamais écraser la sauvegarde locale du même jour.
    const local = noms.at(-1).replace(/\.json\.enc$/, '-distante.json.enc');
    fs.mkdirSync(DOSSIER, { recursive: true });
    fs.writeFileSync(path.join(DOSSIER, local), octets, { mode: 0o600 });
    return local;
}

function etat() {
    const c = config();
    return c ? { active: true, url: c.url, utilisateur: c.utilisateur, parEnv: c.parEnv, dernier } : { active: false, dernier: null };
}

module.exports = { copier, recuperer, enregistrer, oublier, etat, phrase: () => config()?.phrase || '', _internes: { normaliser, enTrop, FICHIER } };
