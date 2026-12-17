// ============================================================
// lib/depots-extensions.js — dépôts d'extensions tiers (SRC-02)
// ------------------------------------------------------------
// Une extension est du JavaScript exécuté par le serveur, avec ses pleins
// droits. Le canal officiel est vérifié par empreintes (SEC-07, SEC-08) et,
// dès qu'une clé est livrée, par signature (EXT-15). Un dépôt tiers ne peut
// pas valoir moins : ici la signature est OBLIGATOIRE, dès le premier jour.
//
// Format d'un dépôt, servi en https (ou en http sur la machine elle-même) :
//   <adresse>/index.json        { nom, cle, extensions: { id: { version, nom?, type? } } }
//                               `cle` : clé publique Ed25519 (SPKI DER, base64)
//   <adresse>/hashes.json       { id: sha256 }
//   <adresse>/hashes.json.sig   signature Ed25519 détachée de hashes.json
//   <adresse>/<id>/index.js     le code de l'extension
// scripts/extensions/publier-depot.js fabrique les trois premiers.
//
// Confiance à la première rencontre : l'administrateur voit l'empreinte de
// la clé avant d'ajouter le dépôt, et c'est CETTE clé qui est retenue. Si le
// dépôt en change ensuite, ses mises à jour sont bloquées et on le dit : un
// dépôt repris par quelqu'un d'autre ne pousse rien en silence.
//
// Chaque extension installée retient son dépôt d'origine et l'empreinte
// installée : ses mises à jour ne viennent que de là, et le chargeur refuse
// un fichier modifié après coup (comme pour les officielles).
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');
const signature = require('./signature-extensions');

const VALID_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const MAX_DEPOTS = 20;
const MAX_INDEX = 512 * 1024;          // index.json, hashes.json
const MAX_SOURCE = 2 * 1024 * 1024;    // une extension
const RUNTIME_DIR = path.join(__dirname, '..', 'extensions');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function fichier() {
    return path.join(require('./dossiers').dossierDonnees('reglages', 'INKO_REGLAGES_DIR'), 'depots.json');
}
function lire() {
    try {
        const d = JSON.parse(fs.readFileSync(fichier(), 'utf8'));
        return { depots: Array.isArray(d.depots) ? d.depots : [], origines: d.origines && typeof d.origines === 'object' ? d.origines : {} };
    } catch (e) { return { depots: [], origines: {} }; }
}
function ecrire(etat) {
    const f = fichier();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = f + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(etat, null, 2));
    fs.renameSync(tmp, f);
}

class ErreurDepot extends Error {
    constructor(message, code = 'DEPOT_INVALIDE', statut = 400) { super(message); this.code = code; this.status = statut; if (statut >= 500) this.upstream = 'depot'; }
}

/** Une adresse de dépôt : https, ou http sur la machine elle-même. Sans identifiants. */
function normaliserUrl(brut) {
    let u;
    try { u = new URL(String(brut || '').trim()); } catch (e) { throw new ErreurDepot('Adresse invalide. Exemple : https://exemple.org/inko'); }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new ErreurDepot('Un dépôt doit être servi en https.');
    if (u.username || u.password) throw new ErreurDepot('L’adresse ne doit pas contenir d’identifiants.');
    u.hash = ''; u.search = '';
    const s = u.toString().replace(/\/+$/, '');
    if (s.length > 300) throw new ErreurDepot('Adresse trop longue.');
    return s;
}

async function telecharger(url, max) {
    try {
        const r = await axios.get(url, {
            timeout: 15000, maxContentLength: max, maxBodyLength: max, maxRedirects: 2,
            responseType: 'text', transformResponse: [(d) => d], headers: { 'User-Agent': 'Inko' },
        });
        return typeof r.data === 'string' ? r.data : String(r.data);
    } catch (e) {
        const st = e.response && e.response.status;
        throw new ErreurDepot(st ? `Le dépôt répond ${st} pour ${url.split('/').slice(-2).join('/')}.` : 'Le dépôt ne répond pas.', 'DEPOT_INJOIGNABLE', 502);
    }
}

/** La clé du dépôt : Ed25519, et son empreinte lisible (SHA-256 du DER, par groupes). */
function lireCle(b64) {
    let k;
    try { k = crypto.createPublicKey({ key: Buffer.from(String(b64 || ''), 'base64'), format: 'der', type: 'spki' }); }
    catch (e) { throw new ErreurDepot('La clé du dépôt est illisible.'); }
    if (k.asymmetricKeyType !== 'ed25519') throw new ErreurDepot('La clé du dépôt doit être Ed25519.');
    const der = k.export({ format: 'der', type: 'spki' });
    return { cle: k, texte: der.toString('base64'), empreinte: sha256(der).slice(0, 32).match(/.{4}/g).join(' ') };
}

/** index.json, validé. */
async function lireIndex(url) {
    let d;
    try { d = JSON.parse(await telecharger(url + '/index.json', MAX_INDEX)); } catch (e) {
        if (e instanceof ErreurDepot) throw e;
        throw new ErreurDepot('index.json n’est pas du JSON valide.');
    }
    if (!d || typeof d !== 'object') throw new ErreurDepot('index.json est vide.');
    const nom = String(d.nom || '').trim().slice(0, 60);
    if (!nom) throw new ErreurDepot('Le dépôt n’a pas de nom (champ « nom » d’index.json).');
    const cle = lireCle(d.cle);
    const extensions = {};
    for (const [id, e] of Object.entries(d.extensions || {}).slice(0, 200)) {
        if (!VALID_ID.test(id) || !e || typeof e.version !== 'string') continue;
        // SRC-01 : les sites que l'extension a le droit de joindre, publiés
        // dans l'index signé et montrés avant l'installation. Rien d'autre.
        extensions[id] = { version: e.version.slice(0, 20), nom: String(e.nom || id).slice(0, 60), type: e.type === 'novel' ? 'novel' : 'manga',
            hotes: require('./isolement').hotesValides(e.hotes) };
    }
    return { nom, cle, extensions };
}

const officielle = (id) => require('../extensions/loader').estOfficielle(id);

/** Ce qu'on montre avant de faire confiance. */
async function apercu(brut) {
    const url = normaliserUrl(brut);
    const idx = await lireIndex(url);
    const { depots, origines } = lire();
    return {
        url, nom: idx.nom, empreinteCle: idx.cle.empreinte, dejaAjoute: depots.some((x) => x.url === url),
        extensions: Object.entries(idx.extensions).map(([id, e]) => ({
            id, ...e,
            conflit: officielle(id) ? 'officielle' : (origines[id] && origines[id].depot !== url ? 'autre-depot' : null),
        })),
    };
}

/** Ajoute le dépôt, à condition que sa clé soit toujours celle qu'on a montrée. */
async function ajouter(brut, empreinteVue) {
    const url = normaliserUrl(brut);
    const etat = lire();
    if (etat.depots.some((x) => x.url === url)) throw new ErreurDepot('Ce dépôt est déjà ajouté.', 'DEPOT_EXISTANT', 409);
    if (etat.depots.length >= MAX_DEPOTS) throw new ErreurDepot(`${MAX_DEPOTS} dépôts au plus.`, 'TROP_DE_DEPOTS', 409);
    const idx = await lireIndex(url);
    if (!empreinteVue || empreinteVue !== idx.cle.empreinte) {
        throw new ErreurDepot('La clé du dépôt a changé depuis l’aperçu. Vérifie-la de nouveau avant d’ajouter.', 'CLE_CHANGEE', 409);
    }
    etat.depots.push({ url, nom: idx.nom, cle: idx.cle.texte, empreinteCle: idx.cle.empreinte, ajouteLe: new Date().toISOString() });
    ecrire(etat);
    return { url, nom: idx.nom, empreinteCle: idx.cle.empreinte };
}

/** Retire le dépôt. Ses extensions restent installées, sans mises à jour. */
function retirer(brut) {
    const url = normaliserUrl(brut);
    const etat = lire();
    const avant = etat.depots.length;
    etat.depots = etat.depots.filter((x) => x.url !== url);
    if (etat.depots.length === avant) throw new ErreurDepot('Ce dépôt n’est pas dans la liste.', 'DEPOT_ABSENT', 404);
    ecrire(etat);
}

function liste() {
    const { depots, origines } = lire();
    return depots.map((d) => ({
        url: d.url, nom: d.nom, empreinteCle: d.empreinteCle, ajouteLe: d.ajouteLe,
        installees: Object.entries(origines).filter(([, o]) => o.depot === d.url).map(([id]) => id),
    }));
}

/** L'index d'un dépôt retenu, avec SA clé ; une clé changée bloque tout. */
async function indexVerifie(depot) {
    const idx = await lireIndex(depot.url);
    if (idx.cle.texte !== depot.cle) {
        throw new ErreurDepot(`La clé du dépôt « ${depot.nom} » a changé : ses mises à jour sont bloquées. Retire-le et ajoute-le de nouveau si ce changement est attendu.`, 'CLE_CHANGEE', 409);
    }
    return idx;
}

/** Les empreintes signées du dépôt, vérifiées avec la clé retenue. */
async function empreintes(depot) {
    const [texte, sig] = await Promise.all([
        telecharger(depot.url + '/hashes.json', MAX_INDEX),
        telecharger(depot.url + '/hashes.json.sig', 4096).catch(() => null),
    ]);
    const cle = crypto.createPublicKey({ key: Buffer.from(depot.cle, 'base64'), format: 'der', type: 'spki' });
    if (!signature.verifier(texte, sig, cle)) {
        throw new ErreurDepot(`Les empreintes du dépôt « ${depot.nom} » ne sont pas signées par sa clé : rien n’est installé.`, 'SIGNATURE_INVALIDE', 409);
    }
    try { return JSON.parse(texte); } catch (e) { throw new ErreurDepot('hashes.json n’est pas du JSON valide.'); }
}

/**
 * Pour la page Sources : mises à jour et nouveautés de chaque dépôt.
 * @param {{ id: string, version: string }[]} installees
 */
async function etat(installees, cmpVer) {
    const { depots, origines } = lire();
    const parId = Object.fromEntries(installees.map((s) => [s.id, s]));
    const misesAJour = [], nouvelles = [], erreurs = [];
    await Promise.all(depots.map(async (d) => {
        let idx;
        try { idx = await indexVerifie(d); } catch (e) { erreurs.push({ depot: d.url, nom: d.nom, error: e.message, code: e.code }); return; }
        for (const [id, e] of Object.entries(idx.extensions)) {
            const ici = parId[id];
            const origine = origines[id];
            const depot = { url: d.url, nom: d.nom };
            if (ici && origine && origine.depot === d.url) {
                if (cmpVer(e.version, ici.version) > 0) misesAJour.push({ id, name: ici.name, current: ici.version, latest: e.version, depot });
            } else if (!ici && !origine && !officielle(id)) {
                nouvelles.push({ id, name: e.nom, latest: e.version, type: e.type, depot });
            }
        }
    }));
    return { misesAJour, nouvelles, erreurs };
}

/** Le dépôt d'où viendrait `id` : son origine s'il est installé, sinon le seul dépôt qui le publie. */
async function depotPour(id) {
    const { depots, origines } = lire();
    if (origines[id]) {
        const d = depots.find((x) => x.url === origines[id].depot);
        if (!d) throw new ErreurDepot('Le dépôt d’origine de cette extension a été retiré : plus de mises à jour.', 'DEPOT_ABSENT', 409);
        return d;
    }
    for (const d of depots) {
        try { if ((await lireIndex(d.url)).extensions[id]) return d; } catch (e) { /* dépôt muet : on essaie le suivant */ }
    }
    return null;
}

/** Installe ou met à jour `id` depuis son dépôt. Rend { version, sha256 } ou null si aucun dépôt ne la publie. */
async function installer(id) {
    if (!VALID_ID.test(id)) throw new ErreurDepot('identifiant invalide');
    if (officielle(id)) return null;
    const depot = await depotPour(id);
    if (!depot) return null;
    const idx = await indexVerifie(depot);
    const e = idx.extensions[id];
    if (!e) throw new ErreurDepot(`Le dépôt « ${depot.nom} » ne publie plus « ${id} ».`, 'EXTENSION_ABSENTE', 404);
    const { origines } = lire();
    const dir = path.join(RUNTIME_DIR, id);
    if (!origines[id] && fs.existsSync(path.join(dir, 'index.js'))) {
        throw new ErreurDepot(`Une extension « ${id} » est déjà installée sans venir de ce dépôt : rien n’est remplacé.`, 'CONFLIT', 409);
    }
    const attendu = (await empreintes(depot))[id];
    if (!attendu) throw new ErreurDepot(`Aucune empreinte signée pour « ${id} » : installation refusée.`, 'EMPREINTE_ABSENTE', 409);
    const src = await telecharger(`${depot.url}/${encodeURIComponent(id)}/index.js`, MAX_SOURCE);
    if (sha256(Buffer.from(src, 'utf8')) !== attendu) throw new ErreurDepot('empreinte SHA-256 invalide (source rejetée)', 'EMPREINTE_INVALIDE', 409);
    if (!/module\.exports/.test(src)) throw new ErreurDepot('source invalide');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.js'), src);
    const etatNeuf = lire();
    etatNeuf.origines[id] = { depot: depot.url, version: e.version, sha256: attendu, hotes: e.hotes || [], le: new Date().toISOString() };
    ecrire(etatNeuf);
    return { version: e.version, sha256: attendu, hotes: e.hotes || [], depot: { url: depot.url, nom: depot.nom } };
}

/** Pour le chargeur : null si intègre ou sans origine ; sinon la raison du refus. */
function integrite(id, file) {
    const o = lire().origines[id];
    if (!o || !o.sha256) return null;
    let got;
    try { got = sha256(fs.readFileSync(file)); } catch (e) { return `illisible (${e.code || e.message})`; }
    return got === o.sha256 ? null : `empreinte différente de celle installée depuis ${o.depot}`;
}
const origine = (id) => lire().origines[id] || null;
/** { url, nom } du dépôt d'origine, pour l'affichage ; null pour une officielle. */
function depotDe(id) {
    const { depots, origines } = lire();
    const o = origines[id];
    if (!o) return null;
    const d = depots.find((x) => x.url === o.depot);
    return { url: o.depot, nom: d ? d.nom : null, retire: !d };
}

module.exports = { normaliserUrl, lireCle, apercu, ajouter, retirer, liste, etat, installer, integrite, origine, depotDe, ErreurDepot, _fichier: fichier };
