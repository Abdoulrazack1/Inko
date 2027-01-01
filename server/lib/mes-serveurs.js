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
const dns = require('dns');
const crypto = require('crypto');
const axios = require('axios');
const coffre = require('./crypto');
const { hoteLocal, normaliser } = require('./adresse-serveur');

const TYPES = { komga: require('./serveurs/komga'), kavita: require('./serveurs/kavita'), suwayomi: require('./serveurs/suwayomi'), opds: require('./serveurs/opds') };
const MAX_SERVEURS = 20, MAX_SOURCES = 300;
const DOMAINE = '.inko.invalid';   // « .invalid » n'existe pour personne (RFC 2606)
const CLE_IMAGES = crypto.createHmac('sha256', String(require('./secret'))).update('images des serveurs').digest();

const erreur = (message, status = 400) => Object.assign(new Error(message), { status });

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
async function demander(s, chemin, /** @type {any} */ { method = 'GET', params, data, headers, type = 'json', delai = 30_000, max = 40 * 1024 * 1024 } = {}) {
    if (s.interne) {
        if (!await require('./moteur-mihon').pretBientot()) throw erreur('Le moteur des extensions Mihon démarre encore. Réessaie dans un instant.', 503);
        s = interne() || s;     // il a pu changer de port
    }
    const local = hoteLocal(new URL(s.url).hostname);
    return axios.request({
        method, url: (TYPES[s.type].adresseEntiere ? new URL(s.url).origin : s.url) + chemin, params, data, responseType: type,
        headers: { 'User-Agent': 'Inko', ...TYPES[s.type].entetes(s), ...headers },
        // Un serveur de la maison ne passe ni par un proxy ni par un DNS public.
        ...(local ? { proxy: false, lookup: dns.lookup } : {}),
        maxRedirects: 0, timeout: delai, maxContentLength: max, validateStatus: () => true,
    }).catch((e) => { throw erreur(s.interne ? 'Le moteur des extensions Mihon ne répond pas encore. Réessaie dans un instant, ou relance-le depuis la page Sources.' : `${s.nom} est injoignable (${e.code || 'réseau'}). Vérifie que le serveur est allumé.`, 502); });
}
function exiger(s, r) {
    if (r.status >= 200 && r.status < 300) return r;
    // Gallica, 1er janvier 2027 : Cloudflare demande à un navigateur de prouver qu'il en est un.
    if (r.status === 403 && /cloudflare/i.test(r.headers?.server || '')) throw erreur(`${s.nom} n’accepte que les navigateurs : Inko ne peut pas l’ouvrir.`, 502);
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
    return lire().filter((s) => !s.arrete).flatMap((s) => {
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
const publier = (s) => ({ id: s.id, type: s.type, typeNom: TYPES[s.type].nom, nom: s.nom, url: s.url, utilisateur: s.utilisateur, sources: (s.sources || []).length, ...(s.interne ? { interne: true } : {}) });

/** Le formulaire, vérifié et complété par ce qui est déjà gardé. */
function lireFormulaire(corps) {
    const avant = corps.id ? lire().find((s) => s.id === corps.id) : null;
    if (corps.id && !avant) throw erreur('Serveur inconnu.', 404);
    if (avant && avant.interne) return { ...avant };   // SRC-13 : seules ses sources se choisissent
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
const lister = garde(() => ({ serveurs: lire().filter((s) => !s.arrete).map(publier) }));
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
        s.sources = r.sources.filter((x) => voulues.has(x.id)).slice(0, MAX_SOURCES);
    }
    const autres = lire().filter((x) => x.id !== s.id);
    if (autres.length >= MAX_SERVEURS) throw erreur(`${MAX_SERVEURS} serveurs au plus.`);
    ecrire([...autres, s].sort((a, b) => a.nom.localeCompare(b.nom, 'fr')));
    return { serveur: publier(s) };
});
const oublier = garde(async (req) => {
    const parti = lire().find((s) => s.id === req.params.id);
    if (parti && parti.interne) throw erreur('Ce moteur se retire depuis « Extensions Mihon ».', 409);
    const reste = lire().filter((s) => s !== parti);
    if (reste.length === lire().length) throw erreur('Serveur inconnu.', 404);
    ecrire(reste);
    if (TYPES[parti.type].oublier) TYPES[parti.type].oublier(parti);
    return { ok: true };
});

// ── SRC-13 : le moteur que le hub lance lui-même ────────────
const interne = () => lire().find((s) => s.interne) || null;
/** Garde l'identifiant et les sources d'une fois sur l'autre : les séries en dépendent. */
function poserInterne(s) {
    const avant = interne();
    if (avant && !avant.arrete && avant.url === s.url && avant.secret === s.secret) return;
    const neuf = { sources: [], ...avant, id: avant ? avant.id : 'srv' + crypto.randomBytes(3).toString('hex'), ...s, interne: true, arrete: false };
    ecrire([...lire().filter((x) => x !== avant), neuf].sort((a, b) => a.nom.localeCompare(b.nom, 'fr')));
}
/** Les sources quittent le catalogue ; l'entrée reste, pour les retrouver si le moteur revient. */
function retirerInterne() {
    const s = interne();
    if (s) ecrire(lire().map((x) => (x === s ? { ...s, arrete: true } : x)));
}

// ── SRC-13 : les extensions d'un Suwayomi ───────────────────
function suwayomi(id) {
    const s = lire().find((x) => x.id === id && x.type === 'suwayomi');
    if (!s) throw erreur('Serveur inconnu.', 404);
    return s;
}
/** Après une installation ou un retrait : les sources disparues partent, les nouvelles arrivent. */
async function accorder(id, nouvelles, langues) {
    const { sources: vues } = await TYPES.suwayomi.essayer(client(suwayomi(id)));
    const s = suwayomi(id), deja = new Set((s.sources || []).map((x) => x.id)), voulues = new Set(['multi', ...langues]);
    const ajoutees = new Set(nouvelles.flatMap((ext) => {
        const siennes = vues.filter((x) => x.ext === ext), dansMaLangue = siennes.filter((x) => voulues.has(x.lang.split('-')[0].toLowerCase()));
        // Une extension d'une seule autre langue a été choisie pour elle.
        return dansMaLangue.length ? dansMaLangue : siennes;
    }).map((x) => x.id));
    const retenues = vues.filter((x) => deja.has(x.id) || ajoutees.has(x.id));
    ecrire(lire().map((x) => (x.id === id ? { ...x, sources: retenues.slice(0, MAX_SOURCES) } : x)));
    return { ajoutees: retenues.slice(0, MAX_SOURCES).filter((x) => ajoutees.has(x.id) && !deja.has(x.id)).map((x) => x.nom), pleine: retenues.length > MAX_SOURCES };
}
const Ext = require('./serveurs/suwayomi-extensions');
const extensions = garde((req) => Ext.lister(client(suwayomi(req.params.id)), req.query.frais === '1'));
const extensionsAgir = garde(async (req) => {
    const { ids, action, langues } = req.body || {};
    const liste = (Array.isArray(ids) ? ids : []).map(String).slice(0, 50);
    await Ext.agir(client(suwayomi(req.params.id)), liste, String(action || ''));
    const l = (Array.isArray(langues) && langues.length ? langues : ['fr', 'en']).map((x) => String(x).slice(0, 8).toLowerCase());
    return { ok: true, ...(await accorder(req.params.id, action === 'installer' ? liste : [], l)) };
});
const extensionsDepot = garde(async (req) => {
    const c = client(suwayomi(req.params.id)), { url, retirer } = req.body || {};
    if (retirer === true) { await Ext.retirerDepot(c, url); return Ext.lister(c, false); }
    await Ext.ajouterDepot(c, url);
    return Ext.lister(c, true);
});

module.exports = { interne, poserInterne, retirerInterne, extensions, extensionsAgir, extensionsDepot, sources, estImage, lireImage, telechargerImage, lister, essayer, enregistrer, oublier, _internes: { normaliser, hoteLocal, client, reinitialiser: () => { cache = null; } } };
