// ============================================================
// mes-serveurs.js — Komga, Kavita, Suwayomi et les catalogues OPDS comme sources (SRC-12)
// ------------------------------------------------------------
// Beaucoup de lecteurs ont déjà un serveur de mangas chez eux. L'administrateur
// donne son adresse et sa clé ; ses séries deviennent des sources comme les
// autres : catalogue, recherche, suivi, téléchargement, statistiques.
//
// ── Ce qui reste sur le hub ─────────────────────────────────
// La clé, chiffrée, et l'adresse du serveur : une page ou un autre compte n'en
// voient rien. Les images portent donc une adresse FICTIVE
// (https://srv1a2b3c.inko.invalid/…) que seul le proxy d'images sait traduire.
// Elle est signée : sans signature, /api/img deviendrait un guichet ouvert sur
// tout le serveur, avec les droits de la clé.
//
// Aucune redirection n'est suivie : elle emmènerait la clé ailleurs.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const net = require('net');
const dns = require('dns');
const crypto = require('crypto');
const axios = require('axios');
const coffre = require('./crypto');

const TYPES = { komga: require('./serveurs/komga'), kavita: require('./serveurs/kavita'), suwayomi: require('./serveurs/suwayomi'), opds: require('./serveurs/opds') };
const MAX_SERVEURS = 20;
const DOMAINE = '.inko.invalid';   // « .invalid » n'existe pour personne (RFC 2606)
const CLE_IMAGES = crypto.createHmac('sha256', String(require('./secret'))).update('images des serveurs').digest();

const erreur = (message, status = 400) => Object.assign(new Error(message), { status });

// ── Adresses ────────────────────────────────────────────────
/** Un nom sans point est celui d'un conteneur ou d'une machine du réseau. */
function hoteLocal(hote) {
    const h = hote.replace(/^\[|\]$/g, '').toLowerCase();
    if (net.isIPv4(h)) return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(h);
    if (net.isIPv6(h)) return h === '::1' || /^f[cd]/.test(h);
    return !h.includes('.') || /\.(local|lan|home|internal|localhost|home\.arpa)$/.test(h);
}

/** L'adresse du serveur, sans « / » final, ou une erreur qui dit quoi corriger. `entiere` : celle d'un flux, gardée telle quelle. */
function normaliser(brut, entiere = false) {
    const texte = String(brut || '').trim();
    let u;
    try { u = new URL(/^[a-z]+:\/\//i.test(texte) ? texte : 'http://' + texte); } catch (e) { throw erreur('Adresse invalide. Exemple : http://192.168.1.20:25600'); }
    if (!/^https?:$/.test(u.protocol) || !u.hostname) throw erreur('Adresse invalide. Exemple : http://192.168.1.20:25600');
    if (u.username || u.password) throw erreur('Mets l’identifiant et le mot de passe dans leurs champs, pas dans l’adresse.');
    // Les services internes des hébergeurs (169.254…) ne sont jamais un serveur de mangas.
    if (/^169\.254\./.test(u.hostname) || /^\[?fe80/i.test(u.hostname)) throw erreur('Cette adresse n’est pas celle d’un serveur.');
    if (u.protocol === 'http:' && !hoteLocal(u.hostname)) throw erreur('Adresse en https:// requise hors de ton réseau : ta clé voyagerait en clair.');
    return entiere ? u.origin + u.pathname + u.search : u.origin + u.pathname.replace(/\/+$/, '');
}

// ── Réglage gardé sur le disque ─────────────────────────────
let cache = null;
const fichier = () => path.join(require('./dossiers').dossierDonnees('reglages', 'INKO_REGLAGES_DIR'), 'serveurs.json');
function lire() {
    if (cache) return cache;
    try {
        const j = JSON.parse(fs.readFileSync(fichier(), 'utf8'));
        cache = (Array.isArray(j) ? j : []).filter((s) => s && TYPES[s.type] && /^srv[0-9a-f]{6}$/.test(s.id))
            .map((s) => ({ ...s, secret: coffre.decrypt(s.secret) || '' }));
    } catch (e) { cache = []; }
    return cache;
}
function ecrire(liste) {
    const f = fichier();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + '.tmp', JSON.stringify(liste.map((s) => ({ ...s, secret: coffre.encrypt(s.secret) })), null, 2), { mode: 0o600 });
    fs.renameSync(f + '.tmp', f);
    cache = liste;
    require('../extensions/loader').reload();
}

// ── Parler au serveur ───────────────────────────────────────
function demander(s, chemin, /** @type {any} */ { method = 'GET', params, data, headers, type = 'json', delai = 30_000, max = 40 * 1024 * 1024 } = {}) {
    const local = hoteLocal(new URL(s.url).hostname);
    return axios.request({
        method, url: (TYPES[s.type].adresseEntiere ? new URL(s.url).origin : s.url) + chemin, params, data, responseType: type,
        headers: { 'User-Agent': 'Inko', ...TYPES[s.type].entetes(s), ...headers },
        // Un serveur de la maison ne passe ni par un proxy ni par un DNS public.
        ...(local ? { proxy: false, lookup: dns.lookup } : {}),
        maxRedirects: 0, timeout: delai, maxContentLength: max, validateStatus: () => true,
    }).catch((e) => { throw erreur(`${s.nom} est injoignable (${e.code || 'réseau'}). Vérifie que le serveur est allumé.`, 502); });
}
function exiger(s, r) {
    if (r.status >= 200 && r.status < 300) return r;
    if (r.status === 401 || r.status === 403) throw erreur(`${s.nom} refuse la clé ou le mot de passe.`, 502);
    if (r.status >= 300 && r.status < 400) throw erreur(`${s.nom} redirige ailleurs : donne son adresse finale.`, 502);
    if (r.status === 404) throw erreur(`Introuvable sur ${s.nom}.`, 404);
    throw erreur(`${s.nom} a répondu par une erreur (${r.status}).`, 502);
}

/** Ce qu'un type de serveur reçoit pour travailler : des appels, et des images signées. */
function client(s) {
    return {
        serveur: s, erreur,
        demander: (chemin, o) => demander(s, chemin, o),
        exiger: (r) => exiger(s, r),
        async json(chemin, o) {
            const r = exiger(s, await demander(s, chemin, o));
            if (r.data === null || typeof r.data !== 'object') throw erreur(`Cette adresse n’est pas celle d’un serveur ${TYPES[s.type].nom}.`, 502);
            return r.data;
        },
        image: (chemin) => adresseImage(s, chemin),
        // Deux serveurs numérotent chacun leurs séries à partir de 1.
        idSerie: (id) => `${s.id}-${id}`,
        lireSerie(id) {
            const m = new RegExp(`^${s.id}-([A-Za-z0-9]{1,40})$`).exec(String(id));
            if (!m) throw erreur(`Série introuvable sur ${s.nom}.`, 404);
            return m[1];
        },
    };
}

// ── Images ──────────────────────────────────────────────────
const signature = (id, chemin) => crypto.createHmac('sha256', CLE_IMAGES).update(id + ' ' + chemin).digest('base64url').slice(0, 32);
function adresseImage(s, chemin) {
    // `new URL` normalise maintenant ce que la vérification relira plus tard.
    const u = new URL('https://' + s.id + DOMAINE + chemin);
    u.searchParams.set('inko', signature(s.id, cheminDe(u)));
    return u.href;
}
function cheminDe(u) {
    const p = new URLSearchParams(u.search);
    p.delete('inko');
    const q = p.toString();
    return u.pathname + (q ? '?' + q : '');
}
const estImage = (url) => { try { return new URL(url).hostname.endsWith(DOMAINE); } catch (e) { return false; } };
/** Le serveur et le chemin d'une image à nous, ou null si la signature ne va pas. */
function lireImage(url) {
    const u = new URL(url);
    const s = lire().find((x) => x.id + DOMAINE === u.hostname);
    const chemin = cheminDe(u);
    const recue = Buffer.from(u.searchParams.get('inko') || '');
    const juste = Buffer.from(s ? signature(s.id, chemin) : '');
    return s && recue.length === juste.length && crypto.timingSafeEqual(recue, juste) ? { s, chemin } : null;
}
async function telechargerImage(url) {
    const vu = lireImage(url);
    if (!vu) throw erreur('image non signée', 403);
    const { s, chemin } = vu;
    if (TYPES[s.type].image) return TYPES[s.type].image(client(s), chemin);
    const reel = TYPES[s.type].cheminImage ? TYPES[s.type].cheminImage(s, chemin) : chemin;
    return Buffer.from(exiger(s, await demander(s, reel, { type: 'arraybuffer', headers: { Accept: 'image/*' }, delai: 90_000 })).data);
}

// ── Les sources à enregistrer ───────────────────────────────
function sources() {
    return lire().flatMap((s) => {
        try {
            return TYPES[s.type].sources(client(s)).map((src) => ({
                version: '1.0.0', type: 'manga', unit: 'chapter', nsfw: false, baseUrl: '', cacheTtl: 300, filters: [],
                capabilities: ['popular', 'latest', 'search', 'manga', 'chapters', 'pages'],
                ...src, serveur: { id: s.id, type: s.type, nom: s.nom },
            }));
        } catch (e) { console.warn(`[serveurs] ${s.id} : ${e.message}`); return []; }
    });
}

// ── Réglages (administrateur) ───────────────────────────────
/** Ce que l'écran montre : jamais la clé. */
const publier = (s) => ({ id: s.id, type: s.type, typeNom: TYPES[s.type].nom, nom: s.nom, url: s.url, utilisateur: s.utilisateur, sources: (s.sources || []).length });

/** Le formulaire, vérifié et complété par ce qui est déjà gardé. */
function lireFormulaire(corps) {
    const avant = corps.id ? lire().find((s) => s.id === corps.id) : null;
    if (corps.id && !avant) throw erreur('Serveur inconnu.', 404);
    const type = avant ? avant.type : corps.type;
    if (!Object.prototype.hasOwnProperty.call(TYPES, type)) throw erreur('Choisis le type de serveur.');
    const url = normaliser(corps.url, TYPES[type].adresseEntiere);
    const utilisateur = String(corps.utilisateur || '').trim();
    if (lire().some((s) => s.url === url && s !== avant)) throw erreur('Ce serveur est déjà connecté.', 409);
    // Champ laissé vide = inchangé, mais seulement vers le même serveur et le
    // même compte : sinon changer l'adresse enverrait la clé gardée ailleurs.
    const meme = avant && avant.url === url && avant.utilisateur === utilisateur;
    const secret = String(corps.secret || '').trim() || (meme ? avant.secret : '');
    if (!secret && (TYPES[type].cleRequise || utilisateur)) throw erreur(utilisateur ? 'Mot de passe requis.' : 'Clé d’accès requise.');
    return {
        id: avant ? avant.id : 'srv' + crypto.randomBytes(3).toString('hex'), type, url, utilisateur, secret,
        nom: String(corps.nom || '').trim().slice(0, 60) || TYPES[type].nom, sources: avant ? avant.sources : [],
    };
}

const garde = (f) => async (req, res, next) => {
    try { res.json(await f(req)); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); next(e); }
};
const lister = garde(() => ({ serveurs: lire().map(publier) }));
/** Essaie sans rien garder ; rend ce que le serveur propose. */
const essayer = garde(async (req) => {
    const s = lireFormulaire(req.body || {});
    const { garde: _, ...r } = await TYPES[s.type].essayer(client(s));
    const choisies = new Set((s.sources || []).map((x) => x.id));
    return { ok: true, ...r, ...(r.sources ? { sources: r.sources.map((x) => ({ ...x, choisie: choisies.has(x.id) })) } : {}) };
});
const enregistrer = garde(async (req) => {
    const s = lireFormulaire(req.body || {});
    const r = await TYPES[s.type].essayer(client(s));   // un serveur muet ne devient pas une source
    Object.assign(s, r.garde);
    if (r.sources) {
        const voulues = new Set((req.body.sources || []).map(String));
        s.sources = r.sources.filter((x) => voulues.has(x.id)).slice(0, 100);
    }
    const autres = lire().filter((x) => x.id !== s.id);
    if (autres.length >= MAX_SERVEURS) throw erreur(`${MAX_SERVEURS} serveurs au plus.`);
    ecrire([...autres, s].sort((a, b) => a.nom.localeCompare(b.nom, 'fr')));
    return { serveur: publier(s) };
});
const oublier = garde(async (req) => {
    const parti = lire().find((s) => s.id === req.params.id);
    const reste = lire().filter((s) => s !== parti);
    if (reste.length === lire().length) throw erreur('Serveur inconnu.', 404);
    ecrire(reste);
    if (TYPES[parti.type].oublier) TYPES[parti.type].oublier(parti);
    return { ok: true };
});

module.exports = { sources, estImage, lireImage, telechargerImage, lister, essayer, enregistrer, oublier, _internes: { normaliser, hoteLocal, client, reinitialiser: () => { cache = null; } } };
