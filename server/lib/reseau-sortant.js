// ============================================================
// lib/reseau-sortant.js — par où sortent les requêtes du hub (CNF-07)
// ------------------------------------------------------------
// Trois choix, explicites et réversibles, faits par l'administrateur :
//
//   · un PROXY HTTP(S) — le sien : un proxy d'entreprise, un relais de son
//     réseau, un VPN qui en expose un. Inko n'en propose aucun et n'en fait
//     pas tourner plusieurs : ce n'est pas un moyen de passer outre le blocage
//     d'un site, c'est le chemin que la personne choisit pour son trafic ;
//   · par SOURCE, direct ou par ce proxy (ou « comme le réglage général ») ;
//   · un DNS CHIFFRÉ (DNS-over-HTTPS) — Cloudflare ou Quad9 — pour que le
//     fournisseur d'accès ne lise plus, dans les requêtes DNS, la liste des
//     sites que le hub contacte.
//
//   · SRC-05 : une NOUVELLE ADRESSE par source, quand le site a déménagé
//     (domaine perdu, certificat tombé). Les requêtes vers l'ancien hôte
//     partent vers le nouveau, sans attendre une mise à jour de l'extension.
//
// Rien ne contourne les protections des sites : ni rotation d'adresses, ni
// changement d'empreinte. Un site qui refuse le hub le refuse aussi par le
// proxy, et la source reste indiquée comme indisponible.
//
// Où le choix s'applique, sans toucher aux extensions (signées) :
//   · axios — un intercepteur sur l'instance par défaut ET sur chaque
//     instance créée ensuite (`axios.create` est enveloppé), qui pose
//     `proxy` et `lookup` sur la requête ;
//   · curl — sorties.js demande ici les arguments à ajouter (`-x`,
//     `--noproxy`, `--doh-url`) avant de lancer le processus.
// Installé en tête de app.js, avant le chargement des extensions.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const dns = require('dns');
const https = require('https');

const DOH = {
    cloudflare: { nom: 'Cloudflare', ip: '1.1.1.1', url: 'https://1.1.1.1/dns-query' },
    quad9: { nom: 'Quad9', ip: '9.9.9.9', url: 'https://9.9.9.9:5053/dns-query' },
};
const CHOIX_SOURCE = new Set(['defaut', 'direct', 'proxy']);
const GENERAL = new Set(['systeme', 'direct', 'proxy']);
const DEFAUT = Object.freeze({ proxy: '', general: 'systeme', doh: 'non', sources: {}, adresses: {} });

let reglages = null;
let installe = false;
let sourcesConnues = () => [];   // [{ id, baseUrl }], posé par app.js après le chargement des extensions

function fichier() {
    return path.join(require('./dossiers').dossierDonnees('reglages', 'INKO_REGLAGES_DIR'), 'reseau.json');
}
function lire() {
    if (reglages) return reglages;
    try { reglages = valider(JSON.parse(fs.readFileSync(fichier(), 'utf8'))); }
    catch (e) { reglages = { ...DEFAUT, sources: {}, adresses: {} }; }
    return reglages;
}

/** Un proxy est une adresse http(s)://hôte:port, avec identifiants facultatifs. */
function lireProxy(adresse) {
    if (!adresse) return null;
    let u;
    try { u = new URL(String(adresse).trim()); } catch (e) { return null; }
    if (!/^https?:$/.test(u.protocol) || !u.hostname || !u.port || u.pathname.replace(/\/$/, '') || u.search || u.hash) return null;
    return u;
}

/**
 * SRC-05 : la nouvelle adresse d'un site, réduite à son origine
 * (https://hôte[:port]). Pas d'identifiants, pas de chemin : c'est le même
 * site, à un autre endroit. Rend null si l'adresse n'en est pas une.
 */
function lireAdresse(adresse) {
    let u;
    try { u = new URL(String(adresse || '').trim()); } catch (e) { return null; }
    if (!/^https?:$/.test(u.protocol) || !u.hostname || u.username || u.password) return null;
    if (u.pathname.replace(/\/$/, '') || u.search || u.hash) return null;
    return u.origin;
}

function erreur(message) { const e = new Error(message); e.status = 400; return e; }
function valider(r) {
    const s = r && typeof r === 'object' ? r : {};
    const proxy = String(s.proxy || '').trim();
    if (proxy && !lireProxy(proxy)) throw erreur('Adresse de proxy invalide : http://hôte:port ou https://hôte:port');
    const general = GENERAL.has(s.general) ? s.general : 'systeme';
    if (general === 'proxy' && !proxy) throw erreur('Indique l’adresse du proxy avant de faire passer le trafic par lui');
    const doh = DOH[s.doh] ? s.doh : 'non';
    const sources = {};
    for (const [id, v] of Object.entries(s.sources || {})) {
        if (!/^[a-z0-9_-]{1,40}$/i.test(id) || !CHOIX_SOURCE.has(v)) continue;
        if (v === 'proxy' && !proxy) throw erreur('Indique l’adresse du proxy avant d’y faire passer une source');
        if (v !== 'defaut') sources[id] = v;
    }
    const adresses = {};
    for (const [id, v] of Object.entries(s.adresses || {})) {
        if (!/^[a-z0-9_-]{1,40}$/i.test(id) || !String(v || '').trim()) continue;
        const o = lireAdresse(v);
        if (!o) throw erreur('Nouvelle adresse invalide : une adresse en https://, sans chemin après le domaine');
        adresses[id] = o;
    }
    return { proxy, general, doh, sources, adresses };
}
function enregistrer(nouveaux) {
    const r = valider(nouveaux);
    const f = fichier();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + '.tmp', JSON.stringify(r, null, 2), { mode: 0o600 });
    fs.renameSync(f + '.tmp', f);
    reglages = r;
    caches.clear();
    return r;
}

/** Les réglages tels que la page les montre : le mot de passe du proxy n'en ressort jamais. */
function publics() {
    const r = lire();
    const u = lireProxy(r.proxy);
    if (u && u.password) u.password = '••••';
    return { ...r, proxy: u ? u.toString().replace(/\/$/, '') : '', dohChoix: Object.fromEntries(Object.entries(DOH).map(([k, v]) => [k, v.nom])) };
}

// ── Décision pour un hôte ───────────────────────────────────
function hoteDe(adresse) {
    try { return new URL(adresse).hostname.toLowerCase(); } catch (e) { return null; }
}
function sourceDe(hote) {
    const adresses = lire().adresses || {};
    for (const s of sourcesConnues()) {
        for (const h of [hoteDe(s.baseUrl), hoteDe(adresses[s.id])]) {
            if (!h) continue;
            const racine = h.split('.').slice(-2).join('.');
            if (hote === h || hote === racine || hote.endsWith('.' + racine)) return s.id;
        }
    }
    return null;
}

/**
 * SRC-05 : où va VRAIMENT une adresse. Si l'hôte est celui d'une source qui
 * a déménagé (le site lui-même, ou sa variante www.), on rend la même adresse
 * sur le nouveau domaine ; sinon, l'adresse telle quelle. Les CDN d'images,
 * eux, ne sont pas touchés : seul le site a changé d'endroit.
 */
function reecrire(adresse) {
    const adresses = lire().adresses || {};
    if (!Object.keys(adresses).length) return adresse;
    let u;
    try { u = new URL(adresse); } catch (e) { return adresse; }
    const h = u.hostname.toLowerCase().replace(/^www\./, '');
    for (const s of sourcesConnues()) {
        const neuve = adresses[s.id];
        const avant = hoteDe(s.baseUrl);
        if (!neuve || !avant || avant.replace(/^www\./, '') !== h) continue;
        const n = new URL(neuve);
        u.protocol = n.protocol;
        u.host = n.host;
        return u.toString();
    }
    return adresse;
}

/** La nouvelle adresse d'une source, ou null. */
function adresseDe(id) { return (lire().adresses || {})[id] || null; }

/** Les hôtes vers lesquels des sources ont déménagé (liste blanche des images). */
function hotesDemenages() {
    return Object.values(lire().adresses || {}).map(hoteDe).filter(Boolean);
}
/** { proxy: URL|null, doh: {…}|null } pour une requête vers `hote`. */
function pourHote(hote) {
    const r = lire();
    const h = String(hote || '').toLowerCase();
    if (!h || h === 'localhost' || /^127\./.test(h) || h === '::1') return { proxy: null, doh: null, local: true };
    const id = sourceDe(h);
    const choix = (id && r.sources[id]) || r.general;
    // « systeme » : on ne touche à rien, les variables HTTPS_PROXY/NO_PROXY de
    // la machine s'appliquent comme avant. « direct » les ignore.
    return { proxy: choix === 'proxy' ? lireProxy(r.proxy) : null, direct: choix === 'direct', doh: DOH[r.doh] || null, local: false };
}

// ── DNS chiffré : un `lookup` compatible avec dns.lookup ─────
const caches = new Map();   // hôte → { adresses, expire }
function demanderDoh(serveur, nom, type) {
    return new Promise((resolve, reject) => {
        const u = new URL(serveur.url);
        u.searchParams.set('name', nom);
        u.searchParams.set('type', type);
        // L'adresse IP du résolveur est écrite en dur : demander au DNS du
        // fournisseur l'adresse du DNS chiffré trahirait l'intention.
        const req = https.get(u, { headers: { accept: 'application/dns-json' }, timeout: 5000 }, (res) => {
            let corps = '';
            res.setEncoding('utf8');
            res.on('data', (d) => { corps += d; if (corps.length > 65536) req.destroy(); });
            res.on('end', () => {
                try {
                    const j = JSON.parse(corps);
                    const code = type === 'AAAA' ? 28 : 1;
                    resolve((j.Answer || []).filter((a) => a.type === code).map((a) => ({ address: a.data, family: code === 28 ? 6 : 4, ttl: a.TTL })));
                } catch (e) { reject(e); }
            });
        });
        req.on('timeout', () => req.destroy(new Error('DNS chiffré : pas de réponse')));
        req.on('error', reject);
    });
}
function lookupDoh(serveur) {
    return function (hostname, options, rappel) {
        if (typeof options === 'function') { rappel = options; options = {}; }
        const opts = typeof options === 'number' ? { family: options } : (options || {});
        const repondre = (adresses) => {
            if (!adresses.length) { const e = new Error(`DNS chiffré : aucune adresse pour ${hostname}`); e.code = 'ENOTFOUND'; return rappel(e); }
            if (opts.all) return rappel(null, adresses.map(({ address, family }) => ({ address, family })));
            rappel(null, adresses[0].address, adresses[0].family);
        };
        if (/^[\d.]+$/.test(hostname) || hostname.includes(':')) return dns.lookup(hostname, options, rappel);
        const cle = serveur.ip + ' ' + hostname + ' ' + (opts.family || 0);
        const c = caches.get(cle);
        if (c && c.expire > Date.now()) return process.nextTick(repondre, c.adresses);
        const types = opts.family === 6 ? ['AAAA'] : opts.family === 4 ? ['A'] : ['A', 'AAAA'];
        Promise.all(types.map((t) => demanderDoh(serveur, hostname, t).catch(() => [])))
            .then((l) => {
                const adresses = l.flat();
                const ttl = Math.min(300, Math.max(30, ...adresses.map((a) => a.ttl || 60)));
                if (adresses.length) caches.set(cle, { adresses, expire: Date.now() + ttl * 1000 });
                repondre(adresses);
            });
    };
}

// ── Branchements ────────────────────────────────────────────
function configAxios(config) {
    let hote = null;
    let complete;
    try { complete = new URL(config.url || '', config.baseURL || undefined).toString(); } catch (e) { return config; }
    const ailleurs = reecrire(complete);
    if (ailleurs !== complete) {
        // Adresse complète : `baseURL` ne doit plus la recomposer.
        config.url = ailleurs;
        config.baseURL = undefined;
        complete = ailleurs;
    }
    try { hote = new URL(complete).hostname; } catch (e) { return config; }
    const d = pourHote(hote);
    if (d.local) return config;
    // « direct » pose `proxy: false` : sans lui, axios suivrait HTTPS_PROXY.
    if (config.proxy === undefined && (d.proxy || d.direct)) {
        config.proxy = d.proxy ? {
            protocol: d.proxy.protocol.replace(':', ''), host: d.proxy.hostname, port: Number(d.proxy.port),
            ...(d.proxy.username ? { auth: { username: decodeURIComponent(d.proxy.username), password: decodeURIComponent(d.proxy.password) } } : {}),
        } : false;
    }
    if (d.doh && !config.lookup) config.lookup = lookupDoh(d.doh);
    return config;
}

/** Les arguments à ajouter à `curl` pour cette adresse. */
function argumentsCurl(url) {
    let hote = null;
    try { hote = new URL(url).hostname; } catch (e) { return []; }
    const d = pourHote(hote);
    if (d.local) return [];
    const args = d.proxy ? ['-x', d.proxy.toString().replace(/\/$/, '')] : d.direct ? ['--noproxy', '*'] : [];
    if (d.doh) args.push('--doh-url', d.doh.url);
    return args;
}

function installer() {
    if (installe) return;
    installe = true;
    let axios;
    try { axios = require('axios'); } catch (e) { return; }
    axios.interceptors.request.use(configAxios);
    const creer = axios.create.bind(axios);
    axios.create = function (...args) {
        const inst = creer(...args);
        inst.interceptors.request.use(configAxios);
        return inst;
    };
}

function connaitreSources(fn) { if (typeof fn === 'function') sourcesConnues = fn; }

// ── Routes ─────────────────────────────────────────────────
function servirLecture(req, res) { res.json(publics()); }
function servirEcriture(req, res, next) {
    try {
        // Chaque page n'envoie que ce qu'elle montre : la carte « Réseau du
        // hub » ne connaît pas les adresses (SRC-05), la page Sources ne
        // connaît qu'elles. Ce qui n'est pas envoyé est gardé ; une adresse
        // vide efface le déménagement de SA source seulement.
        const actuels = lire();
        const corps = { ...actuels, ...(req.body || {}) };
        if (req.body && req.body.adresses && typeof req.body.adresses === 'object') {
            corps.adresses = { ...actuels.adresses, ...req.body.adresses };
        }
        // Le mot de passe masqué revient tel quel : on garde l'ancien.
        const avant = lireProxy(lire().proxy);
        const neuf = lireProxy(corps.proxy);
        if (neuf && avant && decodeURIComponent(neuf.password) === '••••' && neuf.hostname === avant.hostname) {
            neuf.password = avant.password;
            corps.proxy = neuf.toString().replace(/\/$/, '');
        }
        enregistrer(corps);
        res.json(publics());
    } catch (e) { if (e.status === 400) res.status(400).json({ error: e.message }); else next(e); }
}

function _reinitialiser() { reglages = null; caches.clear(); }

module.exports = {
    installer, connaitreSources, pourHote, argumentsCurl, configAxios, reecrire, hotesDemenages, lireAdresse, adresseDe, lookupDoh, enregistrer, publics,
    servirLecture, servirEcriture, _reinitialiser, DOH,
};
