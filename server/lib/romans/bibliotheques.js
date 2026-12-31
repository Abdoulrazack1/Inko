// ============================================================
// lib/romans/bibliotheques.js — ce qu'une extension LNReader s'attend à trouver (SRC-14)
// ------------------------------------------------------------
// Une extension LNReader demande dix modules : trois publics (cheerio,
// htmlparser2, dayjs) et sept propres à LNReader, « @libs/… ». Les voici, sur
// ce qu'Inko a déjà. Ce fichier tourne DANS le processus isolé.
//
// Rien ici ne passe une vérification anti-robot : `fetchViaWebview`, qui sert
// à cela dans LNReader, répond toujours « non ».
// ============================================================
'use strict';
const crypto = require('crypto');
const axios = require('axios');

const MAX = 20 * 1024 * 1024;
const ENTETES = {
    Accept: '*/*', 'Accept-Language': '*', 'Sec-Fetch-Mode': 'cors',
    'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
};

const versObjet = (h) => (h && typeof h.entries === 'function' ? Object.fromEntries(h.entries()) : { ...(h || {}) });
/** Les en-têtes de l'extension l'emportent, quelle que soit leur casse. */
function entetes(siens) {
    const s = versObjet(siens), pris = new Set(Object.keys(s).map((k) => k.toLowerCase()));
    for (const [k, v] of Object.entries(ENTETES)) if (!pris.has(k.toLowerCase())) s[k] = v;
    for (const k of Object.keys(s)) if (s[k] === undefined || s[k] === null) delete s[k];
    return s;
}

/** Comme `fetch`, mais par axios : le proxy choisi par l'administrateur s'y applique. */
async function fetchApi(url, init = {}) {
    const corps = init.body;
    const r = await axios.request({
        url: String(url), method: init.method || 'GET', headers: entetes(init.headers), data: corps,
        // Un texte part tel quel : axios relirait un corps JSON pour le réécrire.
        ...(typeof corps === 'string' ? { transformRequest: [(d) => d] } : {}),
        responseType: 'arraybuffer', validateStatus: () => true, timeout: 25_000, maxRedirects: 5, maxContentLength: MAX, maxBodyLength: MAX,
    });
    const h = new Headers();
    for (const [k, v] of Object.entries(r.headers || {})) {
        if (/^(content-encoding|content-length|transfer-encoding)$/i.test(k)) continue;
        for (const x of Array.isArray(v) ? v : [v]) { try { h.append(k, String(x)); } catch (e) { /* en-tête mal formé */ } }
    }
    const vide = [101, 204, 205, 304].includes(r.status);
    const rep = new Response(vide ? null : r.data, { status: r.status >= 200 && r.status <= 599 ? r.status : 502, headers: h });
    const finale = (r.request && r.request.res && r.request.res.responseUrl) || String(url);
    Object.defineProperty(rep, 'url', { value: finale });
    return rep;
}
async function octets(url, init) {
    const r = await fetchApi(url, init);
    return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
}
async function fetchText(url, init, encodage) {
    const b = await octets(url, init);
    return b ? new TextDecoder(encodage || 'utf-8').decode(b) : '';
}
async function fetchFile(url, init) {
    const b = await octets(url, init);
    return b ? b.toString('base64') : '';
}

/** Gardé le temps du processus : une extension n'écrit rien sur le disque. */
function creerMemoire() {
    const m = new Map();
    const lire = (k) => {
        const x = m.get(k);
        if (x && x.expires && Date.now() > x.expires) { m.delete(k); return undefined; }
        return x;
    };
    return {
        set(k, value, expires) { m.set(k, { created: new Date(), value, expires: expires instanceof Date ? expires.getTime() : expires }); },
        get(k, brut) { const x = lire(k); return brut ? x : x && x.value; },
        getAllKeys: () => [...m.keys()], delete(k) { m.delete(k); }, clearAll() { m.clear(); },
    };
}

/** La seule fonction de @noble/ciphers utilisée : AES-GCM, sceau de 16 octets à la fin. */
function gcm(cle, nonce, aad) {
    const algo = /** @type {import('crypto').CipherGCMTypes} */ (`aes-${cle.length * 8}-gcm`);
    return {
        encrypt(clair) {
            const c = crypto.createCipheriv(algo, cle, nonce);
            if (aad) c.setAAD(aad);
            return new Uint8Array(Buffer.concat([c.update(clair), c.final(), c.getAuthTag()]));
        },
        decrypt(scelle) {
            const b = Buffer.from(scelle), d = crypto.createDecipheriv(algo, cle, nonce, { authTagLength: 16 });
            if (aad) d.setAAD(aad);
            d.setAuthTag(b.subarray(-16));
            return new Uint8Array(Buffer.concat([d.update(b.subarray(0, -16)), d.final()]));
        },
    };
}

// ── Les erreurs, dites en français ──────────────────────────
const PluginError = {
    Captcha: 'CAPTCHA', Cloudflare: 'CLOUDFLARE', RateLimited: 'TROP_DE_DEMANDES', NotFound: 'INTROUVABLE', NovelNotFound: 'ROMAN_INTROUVABLE',
    ChapterNotFound: 'CHAPITRE_INTROUVABLE', AuthRequired: 'COMPTE_REQUIS', EmptyContent: 'VIDE', InvalidResponse: 'REPONSE_INVALIDE', NetworkError: 'RESEAU',
};
const PROTEGE = 'Ce site demande une vérification anti-robot. Inko ne la contourne pas.';
const PHRASES = {
    CAPTCHA: PROTEGE, CLOUDFLARE: PROTEGE, TROP_DE_DEMANDES: 'Ce site reçoit trop de demandes. Réessaie dans quelques minutes.',
    INTROUVABLE: 'Introuvable sur ce site.', ROMAN_INTROUVABLE: 'Ce roman n’est plus sur ce site.', CHAPITRE_INTROUVABLE: 'Ce chapitre n’est plus sur ce site.',
    COMPTE_REQUIS: 'Ce site demande un compte. Inko ne peut pas s’y connecter.', VIDE: 'Ce chapitre est vide sur le site.',
    REPONSE_INVALIDE: 'Ce site a répondu autre chose que prévu.', RESEAU: 'Ce site ne répond pas.',
};
const DE_STATUT = { 401: 'COMPTE_REQUIS', 403: 'CLOUDFLARE', 404: 'INTROUVABLE', 429: 'TROP_DE_DEMANDES', 503: 'CLOUDFLARE' };
function createPluginError(code, o = {}) {
    return Object.assign(new Error(PHRASES[code] || o.message || String(code)), { name: 'PluginError', code, status: o.status, url: o.url });
}
const httpError = (statut, message, url) => createPluginError(DE_STATUT[statut] || 'RESEAU', { status: statut, message, url });
function checkResponse(r, o = {}) {
    if (r.ok || (o.search && r.status === 404)) return r;
    if (r.status === 404 && o.notFoundCode) throw createPluginError(o.notFoundCode, { status: 404, url: r.url });
    throw httpError(r.status, o.message, r.url);
}
const DEFI = /^(bot verification|you are being redirected\.\.\.|un instant\.\.\.|one moment\.\.\.|just a moment\.\.\.|redirecting\.\.\.|attention required! \| cloudflare)$|\bcloudflare\b/i;
const isChallengeHtml = (html) => { const m = /<title[^>]*>([^<]*)<\/title>/i.exec(String(html || '')); return !!m && DEFI.test(m[1].trim()); };
function assertNoChallenge(html, demande, rendue) {
    if (isChallengeHtml(html)) throw createPluginError('CAPTCHA', { status: 403, url: rendue || demande });
}
const isPluginError = (e) => e instanceof Error && Object.prototype.hasOwnProperty.call(PHRASES, String(/** @type {any} */ (e).code));

const LIBS = {
    '@libs/fetch': {
        fetchApi, fetchText, fetchFile,
        fetchViaWebview: async () => ({ ok: false, html: '' }),
        fetchProto: async () => { throw new Error('Cette extension utilise un format qu’Inko ne lit pas encore.'); },
    },
    '@libs/novelStatus': { NovelStatus: { Unknown: 'Unknown', Ongoing: 'Ongoing', Completed: 'Completed', Licensed: 'Licensed', PublishingFinished: 'Publishing Finished', Cancelled: 'Cancelled', OnHiatus: 'On Hiatus', STUB: 'STUB', Inactive: 'Inactive' } },
    '@libs/filterInputs': { FilterTypes: { TextInput: 'Text', Picker: 'Picker', CheckboxGroup: 'Checkbox', Switch: 'Switch', ExcludableCheckboxGroup: 'XCheckbox', MultiText: 'MultiText' } },
    '@libs/storage': { storage: creerMemoire(), localStorage: { get: () => ({}) }, sessionStorage: { get: () => ({}) } },
    '@libs/pluginError': { PluginError, createPluginError, httpError, checkResponse, isChallengeHtml, assertNoChallenge, isPluginError },
    '@libs/isAbsoluteUrl': { isUrlAbsolute: (u) => /^(?:[a-z][a-z\d+.-]*:)?\/\//i.test(String(u || '')) },
    '@libs/aes': { gcm },
};
// Écrits un par un : l'empaqueteur du téléphone (M46) ne suit pas un nom calculé.
const PUBLICS = { cheerio: () => require('cheerio'), htmlparser2: () => require('htmlparser2'), dayjs: () => require('dayjs') };

/** Le `require` donné à l'extension : ces dix modules, et rien d'autre. */
function demander(nom) {
    if (Object.prototype.hasOwnProperty.call(LIBS, nom)) return LIBS[nom];
    if (Object.prototype.hasOwnProperty.call(PUBLICS, nom)) return PUBLICS[nom]();
    throw new Error(`Cette extension demande un module qu’Inko ne fournit pas (« ${nom} »).`);
}

module.exports = { demander, _internes: { fetchApi, fetchText, gcm, creerMemoire, isChallengeHtml, checkResponse } };
