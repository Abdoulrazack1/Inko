// ============================================================
// lib/isolement/enfant.js — le processus où tourne UNE extension isolée (SRC-01)
// ------------------------------------------------------------
// Lancé par lib/isolement/index.js avec le modèle de permissions de Node :
//   · lecture seule de son propre dossier et des modules du serveur ;
//   · aucune écriture, aucun processus enfant, aucun « worker » ;
//   · mémoire bornée (--max-old-space-size) ;
//   · réseau : seulement les hôtes déclarés par l'extension et acceptés à
//     l'installation (contrôle posé AVANT le chargement de l'extension, au
//     niveau de la socket : axios, http, https et fetch y passent tous).
// Le parent l'interroge par messages : { appel, methode, args } → { ok, valeur }.
// ============================================================
'use strict';
const net = require('net');

const Module = require('module');
const path = require('path');

const [, , cheminExtension, droitsJson, dossierModules] = process.argv;

// Un module nommé (« axios », « cheerio ») se cherche dans ceux du serveur :
// remonter l'arborescence depuis l'extension toucherait des dossiers que le
// processus n'a pas le droit de lire.
const resoudre = Module._resolveFilename;
Module._resolveFilename = function (demande, parent, estPrincipal, options) {
    const nomme = typeof demande === 'string' && !demande.startsWith('.') && !path.isAbsolute(demande) && !demande.startsWith('node:') && !Module.isBuiltin(demande);
    return resoudre.call(this, demande, parent, estPrincipal, nomme && dossierModules ? { ...(options || {}), paths: [dossierModules] } : options);
};
const droits = JSON.parse(droitsJson || '{}');
const hotes = new Set((droits.hotes || []).map((h) => String(h).toLowerCase()));
const proxies = droits.proxies || {};
const hotesProxy = new Set(Object.values(proxies).filter(Boolean).map((u) => { try { return new URL(u).hostname.toLowerCase(); } catch (e) { return ''; } }));

function autorise(hote) {
    const h = String(hote || '').toLowerCase().replace(/^\[|\]$/g, '');
    if (!h) return false;
    if (hotes.has(h) || hotesProxy.has(h)) return true;
    for (const x of hotes) if (x.startsWith('*.') && h.endsWith(x.slice(1))) return true;
    return false;
}
function refuser(hote) {
    const e = new Error(`Accès réseau refusé : « ${hote} » ne fait pas partie des sites déclarés par cette extension.`);
    e.code = 'HOTE_NON_DECLARE';
    return e;
}

// ── Le garde réseau ──
const connecter = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
    // Node appelle souvent connect() avec ses arguments déjà normalisés : [options, rappel].
    const premier = Array.isArray(args[0]) ? args[0][0] : args[0];
    const o = premier;
    const hote = o && typeof o === 'object' ? (o.host || o.hostname || (o.path ? null : 'localhost')) : (typeof (Array.isArray(args[0]) ? args[0][1] : args[1]) === 'string' ? (Array.isArray(args[0]) ? args[0][1] : args[1]) : 'localhost');
    if (o && typeof o === 'object' && o.path) { const e = refuser(o.path); process.nextTick(() => this.destroy(e)); return this; }
    if (!autorise(hote)) { const e = refuser(hote); process.nextTick(() => this.destroy(e)); return this; }
    return connecter.apply(this, args);
};
// TLS passe par la même socket : le garde ci-dessus le couvre.
// Non réinscriptible : l'extension ne peut pas remettre l'original.
Object.defineProperty(net.Socket.prototype, 'connect', { value: net.Socket.prototype.connect, writable: false, configurable: false });

// Le proxy choisi par l'administrateur pour ces hôtes (lib/reseau-sortant).
try {
    const axios = require('axios');
    const poser = (config) => {
        try {
            const h = new URL(config.url || '', config.baseURL || undefined).hostname;
            const p = proxies[h];
            if (config.proxy === undefined) {
                if (p) { const u = new URL(p); config.proxy = { protocol: u.protocol.replace(':', ''), host: u.hostname, port: Number(u.port), ...(u.username ? { auth: { username: decodeURIComponent(u.username), password: decodeURIComponent(u.password) } } : {}) }; }
                else config.proxy = false;
            }
        } catch (e) { /* adresse illisible : axios échouera seul */ }
        return config;
    };
    axios.interceptors.request.use(poser);
    const creer = axios.create.bind(axios);
    axios.create = (...a) => { const i = creer(...a); i.interceptors.request.use(poser); return i; };
} catch (e) { /* axios absent : l'extension ne s'en sert pas */ }

// ── Chargement et description ──
let src;
try { src = droits.adaptateur ? require(droits.adaptateur)(cheminExtension, droits.infos) : require(cheminExtension); }
catch (e) { process.send({ type: 'echec', erreur: String(e && e.message || e) }); process.exit(1); }

function decrire(s) {
    const meta = {}, methodes = [];
    for (const k of Object.keys(s || {})) {
        const v = s[k];
        if (typeof v === 'function') methodes.push(k);
        else { try { meta[k] = JSON.parse(JSON.stringify(v)); } catch (e) { /* non sérialisable : ignoré */ } }
    }
    return { meta, methodes };
}
const serialiser = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

process.on('message', async (m) => {
    if (!m || m.type !== 'appel') return;
    try {
        if (typeof src[m.methode] !== 'function') throw new Error(`Méthode inconnue : ${m.methode}`);
        const valeur = await src[m.methode](...(m.args || []));
        process.send({ type: 'rendu', id: m.id, ok: true, valeur: serialiser(valeur) });
    } catch (e) {
        process.send({ type: 'rendu', id: m.id, ok: false, erreur: { message: String(e && e.message || e).slice(0, 500), code: e && e.code, status: e && (e.status || (e.response && e.response.status)) } });
    }
});
process.send({ type: 'pret', ...decrire(src) });
