// ============================================================
// lib/moteurs.js — les moteurs que le hub sait interroger (ROM-15, ROM-16, LEC-15, DEC-11)
// ------------------------------------------------------------
// Traduire un chapitre ou le dire avec une voix naturelle demande un programme
// à part, que l'administrateur installe chez lui et dont il donne l'adresse. Le hub sert d'intermédiaire :
// la page ne connaît ni l'adresse ni la clé, et un téléphone hors de la maison
// profite du moteur sans qu'il soit ouvert sur Internet.
//
// Un moteur peut aussi être ailleurs. Son nom est alors donné à la page, qui
// demande l'accord du lecteur avant d'y envoyer une ligne.
//
// Aucune redirection n'est suivie : elle emmènerait le texte et la clé ailleurs.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const dns = require('dns');
const axios = require('axios');
const coffre = require('./crypto');
const sons = require('./sons-gardes');
const { hoteLocal, normaliser } = require('./adresse-serveur');

const TYPES = { traduction: require('./moteurs/libretranslate'), voix: require('./moteurs/voix'), texte: require('./moteurs/texte'), sens: require('./moteurs/sens') };
const EN_MEME_TEMPS = 2;     // un petit hub peine déjà sur deux paragraphes à la fois
const EN_ATTENTE = 40;

const erreur = (message, status = 400) => Object.assign(new Error(message), { status });

// ── Réglage gardé sur le disque ─────────────────────────────
let cache = null;
const fichier = () => path.join(require('./dossiers').dossierDonnees('reglages', 'INKO_REGLAGES_DIR'), 'moteurs.json');
function lire() {
    if (cache) return cache;
    cache = {};
    try {
        const j = JSON.parse(fs.readFileSync(fichier(), 'utf8'));
        for (const type of Object.keys(TYPES)) if (j[type] && typeof j[type].url === 'string') cache[type] = { ...j[type], type, secret: coffre.decrypt(j[type].secret) || '' };
    } catch (e) { /* aucun moteur encore */ }
    return cache;
}
function ecrire(tous) {
    const f = fichier();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const clair = Object.fromEntries(Object.entries(tous).map(([type, m]) => [type, { url: m.url, secret: coffre.encrypt(m.secret), infos: m.infos }]));
    fs.writeFileSync(f + '.tmp', JSON.stringify(clair, null, 2), { mode: 0o600 });
    fs.renameSync(f + '.tmp', f);
    cache = tous;
}
function exiger(type) {
    const m = lire()[type];
    if (!m) throw erreur('Aucun moteur réglé sur ce hub.', 404);
    return m;
}

// ── Parler au moteur ────────────────────────────────────────
// Une file par moteur : un chapitre qui se traduit ne coupe pas la voix d'un autre lecteur.
const files = Object.fromEntries(Object.keys(TYPES).map((type) => [type, { actifs: 0, attente: [] }]));
/** @param {any} m @param {string} chemin @param {any} [options] */
async function demander(m, chemin, { method = 'GET', data, headers, type = 'json', delai = 120_000, max = 40 * 1024 * 1024 } = {}) {
    const f = files[m.type];
    if (f.actifs >= EN_MEME_TEMPS) {
        if (f.attente.length >= EN_ATTENTE) throw erreur('Le moteur est très demandé. Réessaie dans un instant.', 503);
        await new Promise((suite) => f.attente.push(suite));
    }
    f.actifs++;
    const local = hoteLocal(new URL(m.url).hostname);
    try {
        const r = await axios.request({
            method, url: m.url + chemin, data, responseType: type, headers: { 'User-Agent': 'Inko', ...headers },
            // Un moteur de la maison ne passe ni par un proxy ni par un DNS public.
            ...(local ? { proxy: false, lookup: dns.lookup } : {}),
            maxRedirects: 0, timeout: delai, maxContentLength: max, validateStatus: () => true,
        }).catch((e) => { throw erreur(e.code === 'ECONNABORTED' ? 'Le moteur met trop de temps à répondre.' : `Le moteur est injoignable (${e.code || 'réseau'}). Vérifie qu’il est allumé.`, 502); });
        if (r.status >= 200 && r.status < 300) return r.data;
        if (r.status === 401 || r.status === 403) throw erreur('Le moteur refuse la clé.', 502);
        if (r.status === 429) throw erreur('Le moteur limite les demandes. Réessaie dans un instant.', 503);
        if (r.status >= 300 && r.status < 400) throw erreur('Le moteur redirige ailleurs : donne son adresse finale.', 502);
        throw Object.assign(erreur(`Le moteur a répondu par une erreur (${r.status}).`, 502), { reponse: r.status });
    } finally { f.actifs--; f.attente.shift()?.(); }
}
const client = (m) => ({ secret: m.secret, infos: m.infos || {}, erreur, demander: (chemin, o) => demander(m, chemin, o) });

// ── Routes ──────────────────────────────────────────────────
const garde = (f) => async (req, res, next) => {
    try { res.json(await f(req)); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); next(e); }
};
/** Ce que chacun peut savoir : ce que le moteur sait faire, et son nom s'il est hors de la maison. */
const ouverts = garde(() => Object.fromEntries(Object.keys(TYPES).map((type) => [type, infosDe(type)])));
const publier = (m) => ({ url: m.url, cle: !!m.secret, ...TYPES[m.type].resumer(m.infos || {}) });
const lister = garde(() => ({ moteurs: Object.fromEntries(Object.entries(lire()).map(([type, m]) => [type, publier(m)])) }));
/** Rien n'est gardé avant que le moteur ait répondu. */
const regler = garde(async (req) => {
    // Le nom vient de notre liste, jamais de la demande : « __proto__ » n'est pas un moteur.
    const type = Object.keys(TYPES).find((t) => t === req.params.type);
    if (!type) throw erreur('Moteur inconnu.', 404);
    const avant = lire()[type], url = normaliser(req.body.url, false, TYPES[type].exemple);
    // Une clé laissée vide est gardée, tant que l'adresse n'a pas changé.
    const m = { type, url, secret: String(req.body.cle || '') || (avant && avant.url === url ? avant.secret : '') };
    m.infos = await TYPES[type].essayer(client(m));
    ecrire({ ...lire(), [type]: m });
    return publier(m);
});
const oublier = garde(async (req) => {
    const parti = lire()[Object.keys(TYPES).find((t) => t === req.params.type) || ''];
    if (!parti) throw erreur('Moteur inconnu.', 404);
    ecrire(Object.fromEntries(Object.entries(lire()).filter(([type]) => type !== parti.type)));
    if (parti.type === 'voix') await sons.vider();
    return { ok: true };
});
const traduire = garde(async (req) => {
    const { de, vers, textes } = req.body;
    if (textes.reduce((n, t) => n + t.length, 0) > 20_000) throw erreur('Trop de texte d’un coup.', 413);
    return { textes: await TYPES.traduction.traduire(client(exiger('traduction')), { de, vers, textes }) };
});
/** Le texte d'un morceau de planche. L'image n'est gardée nulle part. */
const lireTexte = garde(async (req) => {
    const m = exiger('texte'), octets = Buffer.from(req.body.image, 'base64');
    if (!/^(\x89PNG|\xff\xd8\xff)/.test(octets.subarray(0, 4).toString('latin1'))) throw erreur('Image illisible.', 415);
    return { texte: await TYPES.texte.lire(client(m), { octets, langue: req.body.langue, vertical: req.body.vertical === true, epars: req.body.epars === true }) };
});
/** Pour recherche-sens.js : ce que sait le moteur, et des textes changés en nombres. */
function infosDe(type) {
    const m = lire()[type], hote = m && new URL(m.url).hostname;
    return m ? { ...m.infos, ailleurs: hoteLocal(hote) ? null : hote } : null;
}
const nombres = (textes, question) => TYPES.sens.nombres(client(exiger('sens')), textes, question);
/** Une phrase dite : le son lui-même, relu du disque quand il a déjà été fait. */
async function parler(req, res, next) {
    try {
        const { texte, voix } = req.body, m = exiger('voix');
        if (!m.infos?.voix?.some((v) => v.id === voix)) throw erreur('Le moteur n’a plus cette voix.', 422);
        const octets = await sons.prendre(sons.empreinte(m.url, m.infos.modele, voix, texte), () => TYPES.voix.parler(client(m), { texte, voix }));
        res.type(TYPES.voix.sorte(octets) || 'application/octet-stream').set('Cache-Control', 'no-store').send(octets);
    } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); next(e); }
}

module.exports = { ouverts, lister, regler, oublier, traduire, parler, lireTexte, infosDe, nombres, _internes: { reinitialiser: () => { cache = null; } } };
