// lib/livres-audio.js — les livres audio gratuits de LibriVox (M27)
//
// Le hub cherche et relaie le son, comme pour les couvertures : l'appareil ne
// contacte personne, et le mode strict marche. Il ne va que chez Internet
// Archive, redirections comprises, et ne relaie qu'un livre de LibriVox.
'use strict';
const axios = require('axios');
const { pipeline } = require('stream/promises');
const audio = require('./audio-fichier');
const { pool } = require('../config/db');
const R = require('./du-site')('assets/js/livres-audio-regles.js');

const DELAI = 25000, SAUTS = 5, MAX = 12 * 1024 * 1024, GARDE = 60 * 60 * 1000, CASIERS = 200;
const refus = (message, status = 502) => Object.assign(new Error(message), { status, expose: true });
const chezArchive = (u) => u.protocol === 'https:' && !u.username && !u.port && /(^|\.)archive\.org$/.test(u.hostname);

/**
 * Une demande à Internet Archive, qui répartit ses fichiers : chaque redirection
 * est vérifiée. Par axios, donc par le proxy et le DNS choisis pour le hub (CNF-07).
 * @param {string} adresse
 * @param {{ headers?: Record<string, string>, signal?: AbortSignal, appel?: (o: any) => Promise<any> }} [options]
 */
async function demander(adresse, { headers = {}, signal, appel = axios.request } = {}) {
    let u = new URL(adresse);
    for (let saut = 0; saut <= SAUTS; saut++) {
        if (!chezArchive(u)) throw refus('Internet Archive renvoie vers un autre site.');
        let r;
        try {
            r = await appel({ url: u.href, headers: { 'User-Agent': 'Inko', ...headers }, responseType: 'stream', maxRedirects: 0, decompress: !headers['Accept-Encoding'], validateStatus: () => true, signal, timeout: DELAI });
        } catch (e) { throw refus(e.code === 'ECONNABORTED' || e.code === 'ETIMEDOUT' ? 'LibriVox ne répond pas.' : 'LibriVox est injoignable.', e.code === 'ECONNABORTED' || e.code === 'ETIMEDOUT' ? 504 : 502); }
        const vers = r.status >= 300 && r.status < 400 && r.headers.location;
        if (!vers) return r;
        r.data.destroy();
        try { u = new URL(vers, u); } catch (e) { throw refus('Redirection illisible.'); }
    }
    throw refus('Trop de redirections.');
}

const garde = new Map();   // adresse → { le, valeur }, déjà réduite par les règles
async function lu(adresse, lire, options) {
    const la = garde.get(adresse);
    if (la && Date.now() - la.le < GARDE) return la.valeur;
    const r = await demander(adresse, options);
    if (r.status !== 200) { r.data.destroy(); throw refus(`LibriVox a refusé (${r.status}).`, r.status === 404 || r.status === 429 ? r.status : 502); }
    const morceaux = [];
    let poids = 0, brut;
    const minuteur = setTimeout(() => r.data.destroy(refus('LibriVox ne répond pas.', 504)), DELAI);
    try {
        for await (const m of r.data) {
            poids += m.length;
            if (poids > MAX) throw refus('Réponse trop volumineuse.');
            morceaux.push(m);
        }
    } catch (e) { throw e.expose ? e : refus('LibriVox est injoignable.'); } finally { clearTimeout(minuteur); }
    try { brut = JSON.parse(Buffer.concat(morceaux).toString('utf8')); } catch (e) { throw refus('Le catalogue de LibriVox a répondu autre chose que prévu.'); }
    let valeur;
    try { valeur = lire(brut); } catch (e) { throw e.status ? Object.assign(e, { expose: true }) : e; }
    if (garde.size >= CASIERS) garde.delete(garde.keys().next().value);
    garde.set(adresse, { le: Date.now(), valeur });
    return valeur;
}
const chercher = (o, options) => lu(R.adresseRecherche(o), (j) => R.lireRecherche(j, Math.max(1, Math.floor(Number(o.page)) || 1)), options);
const livre = (id, options) => {
    if (!R.ID.test(id)) throw refus('Ce livre audio n’est pas chez LibriVox.', 404);
    return lu(R.adresseLivre(id), (j) => R.lireLivre(j, id), options);
};

const PREFIXE = 'librivox:';
const dire = (e, res, next) => (e.expose ? res.status(e.status).json({ error: e.message }) : next(e));

// GET /api/livres-audio?q=&langue=&page=
async function rechercher(req, res, next) {
    try { res.json(await chercher({ q: String(req.query.q || ''), langue: String(req.query.langue || ''), page: req.query.page })); } catch (e) { dire(e, res, next); }
}
// GET /api/livres-audio/:id — le livre, et une adresse d'écoute par partie
async function ouvrir(req, res, next) {
    try {
        const l = await livre(req.params.id), base = `/livres-audio/flux/${audio.jeton(req.user, PREFIXE + l.id)}`;
        res.json({ ...l, parties: l.parties.map(({ titre, duree }, i) => ({ titre, duree, flux: `${base}/${i}` })) });
    } catch (e) { dire(e, res, next); }
}
/** Le livre d'un jeton d'écoute, si le compte existe toujours. */
async function livreDuJeton(t) {
    const j = audio.lireJeton(t);
    if (!j || !String(j.f).startsWith(PREFIXE)) return null;
    const [[u]] = await pool.query('SELECT banned, token_version FROM users WHERE id = ?', [j.u]);
    return !u || u.banned || (u.token_version || 0) !== j.tv ? null : livre(String(j.f).slice(PREFIXE.length));
}

const RENDUS = ['content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag'];
/** Relaie un fichier son, par morceaux : le morceau demandé part tel quel. */
async function relayer(adresse, req, res, options = {}) {
    const fin = new AbortController();
    res.on('close', () => fin.abort());
    const range = /^bytes=\d*-\d*$/.test(req.headers.range || '') ? { Range: req.headers.range } : {};
    const r = await demander(adresse, { ...options, signal: fin.signal, headers: { ...range, 'Accept-Encoding': 'identity' } });
    if (![200, 206, 416].includes(r.status)) { r.data.destroy(); throw refus(`LibriVox a refusé (${r.status}).`, r.status === 404 ? 404 : 502); }
    res.status(r.status).set({ 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=43200', 'X-Content-Type-Options': 'nosniff' });
    for (const h of RENDUS) if (r.headers[h]) res.set(h, String(r.headers[h]));
    // Le lecteur coupe dès qu'on saute ailleurs : ce n'est pas une panne.
    try { await pipeline(r.data, res); } catch (e) { res.destroy(); }
}
// GET /api/livres-audio/flux/:jeton/:n — une balise <audio> n'envoie pas d'en-tête : le jeton est l'accès
async function flux(req, res, next) {
    try {
        const l = await livreDuJeton(req.params.jeton), p = l && l.parties[Number(req.params.n)];
        if (!p) return res.status(404).json({ error: 'Cette adresse d’écoute n’est plus valable.' });
        await relayer(R.adresseFichier(l.id, p.fichier), req, res);
        return undefined;
    } catch (e) {
        if (res.destroyed || res.headersSent) return undefined;
        return dire(e, res, next);
    }
}

module.exports = { rechercher, ouvrir, flux, _internes: { demander, chercher, livre, relayer, garde, chezArchive } };
