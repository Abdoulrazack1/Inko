// Ce que les transports de copies distantes ont en commun : l'adresse, les
// erreurs qu'on peut lire, et un appel qui ne suit aucune redirection (elle
// emmènerait l'identifiant ailleurs).
'use strict';
const net = require('net');
const axios = require('axios');

const erreur = (message, status = 400) => Object.assign(new Error(message), { status });

function hoteLocal(hote) {
    const h = hote.replace(/^\[|\]$/g, '').toLowerCase();
    if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local')) return true;
    if (net.isIPv4(h)) return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h);
    return net.isIPv6(h) && (h === '::1' || /^f[cd]/.test(h));
}

/** L'adresse, terminée par « / », ou une erreur qui dit quoi corriger. */
function adresse(brut) {
    let u;
    try { u = new URL(String(brut || '').trim()); } catch (e) { throw erreur('Adresse invalide : elle commence par https://'); }
    if (u.username || u.password) throw erreur('Mets l’identifiant et le mot de passe dans leurs champs, pas dans l’adresse.');
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && hoteLocal(u.hostname))) {
        throw erreur('Adresse en https:// requise : ton mot de passe voyagerait en clair.');
    }
    u.search = ''; u.hash = '';
    if (!u.pathname.endsWith('/')) u.pathname += '/';
    return u;
}

const appeler = (options) => axios.request({
    maxRedirects: 0, timeout: 120_000, signal: AbortSignal.timeout(180_000),
    maxBodyLength: Infinity, maxContentLength: 256 * 1024 * 1024,
    validateStatus: () => true, ...options,
    headers: { 'User-Agent': 'Inko', ...(options.headers || {}) },
});

module.exports = { erreur, hoteLocal, adresse, appeler };
