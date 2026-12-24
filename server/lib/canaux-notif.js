// ============================================================
// lib/canaux-notif.js — recevoir ses notifications ailleurs (MAJ-05)
// ------------------------------------------------------------
// Chaque compte choisit ses canaux : courriel, Discord, Telegram, ntfy, Gotify
// ou un webhook. Ils reçoivent ce que reçoit déjà la cloche, au même moment :
// heures calmes, résumé du jour et séries en sourdine ont été appliqués avant
// (lib/notify.js). Le canal d'instance réglé par NOTIF_SORTANTE_URL
// (lib/notif-sortantes.js) reste à part.
//
// Un canal n'est gardé que si un premier essai est arrivé. L'adresse et la clé
// sont chiffrées en base et ne ressortent jamais.
//
// Où cela peut écrire : Discord et Telegram ont une adresse fixe. Pour ntfy,
// Gotify et les webhooks, l'adresse est libre ; seule la personne qui gère le
// hub peut viser son réseau local, les autres comptes sont limités à Internet
// (vérifié à la connexion, pas seulement à la saisie).
//
// Plusieurs nouveautés d'un coup font un seul message : dix séries mises à
// jour ne valent pas dix courriels.
// ============================================================
'use strict';
const net = require('net');
const dns = require('dns');
const axios = require('axios');
const { pool } = require('../config/db');
const coffre = require('./crypto');
const mailer = require('./mailer');

const MAX_CANAUX = 8;
const NOMS = { email: 'Courriel', discord: 'Discord', telegram: 'Telegram', ntfy: 'ntfy', gotify: 'Gotify', webhook: 'Webhook' };
/** Le temps de rassembler ce qui arrive ensemble. */
const ATTENTE = { email: 60_000, autres: 4_000 };
const LIGNES = 15;
const erreur = (message, status = 400) => Object.assign(new Error(message), { status, expose: true });
const EMAIL = /^[^\s@<>",;]{1,64}@[^\s@<>",;]{1,190}\.[^\s@<>",;]{2,}$/;

// ── Ce que la personne a saisi → ce qui est gardé ───────────
function lireAdresse(brut, exemple) {
    let u;
    try { u = new URL(String(brut || '').trim()); } catch (e) { throw erreur(`Adresse invalide. Exemple : ${exemple}`); }
    if (!/^https?:$/.test(u.protocol)) throw erreur(`Adresse invalide. Exemple : ${exemple}`);
    if (u.username || u.password) throw erreur('Retire l’identifiant et le mot de passe de l’adresse.');
    return u;
}
const jetonDe = (v) => {
    const t = String(v || '').trim();
    if (/[\x00-\x20\x7f-￿]/.test(t)) throw erreur('La clé contient un caractère inattendu : recopie-la.');
    return t;
};
const LECTURES = {
    email(s, compte) {
        const adresse = String(s.adresse || compte.email || '').trim();
        if (!EMAIL.test(adresse)) throw erreur('Cette adresse n’est pas complète.');
        // Sinon, un compte pourrait faire écrire le hub à n'importe qui.
        if (!compte.admin && adresse.toLowerCase() !== String(compte.email || '').toLowerCase()) throw erreur('Tu peux recevoir les notifications à l’adresse de ton compte seulement.', 403);
        return { adresse };
    },
    discord(s) {
        const u = lireAdresse(s.adresse, 'https://discord.com/api/webhooks/…');
        const m = /^\/api\/(?:v\d+\/)?webhooks\/(\d{5,25})\/([\w-]{20,120})\/?$/.exec(u.pathname);
        if (!m || !/^(?:(?:ptb|canary)\.)?discord(?:app)?\.com$/.test(u.hostname)) throw erreur('Ce n’est pas un lien de webhook Discord. Il commence par https://discord.com/api/webhooks/');
        return { adresse: `https://discord.com/api/webhooks/${m[1]}/${m[2]}` };
    },
    telegram(s) {
        const jeton = jetonDe(s.jeton), conversation = String(s.conversation || '').trim();
        if (!/^\d{5,15}:[\w-]{30,60}$/.test(jeton)) throw erreur('Ce n’est pas un jeton de robot Telegram. @BotFather le donne à la création du robot.');
        if (conversation && !/^(?:-?\d{1,20}|@\w{4,40})$/.test(conversation)) throw erreur('Le numéro de conversation ne contient que des chiffres.');
        return { jeton, conversation };
    },
    ntfy(s) {
        const u = lireAdresse(s.adresse, 'https://ntfy.sh/mon-sujet');
        if (!/^\/[\w-]{1,64}\/?$/.test(u.pathname)) throw erreur('Ajoute le sujet à la fin de l’adresse. Exemple : https://ntfy.sh/mon-sujet');
        return { adresse: u.origin + u.pathname.replace(/\/$/, ''), jeton: jetonDe(s.jeton) };
    },
    gotify(s) {
        const u = lireAdresse(s.adresse, 'https://gotify.exemple.fr');
        const jeton = jetonDe(s.jeton);
        if (!jeton) throw erreur('Gotify demande la clé d’une application.');
        return { adresse: u.origin + u.pathname.replace(/\/(?:message\/?)?$/, '') + '/message', jeton };
    },
    webhook(s) { return { adresse: lireAdresse(s.adresse, 'https://exemple.fr/inko').href, jeton: jetonDe(s.jeton) }; },
};
/** Ce qui s'affiche dans la liste : de quoi reconnaître le canal, sans rien livrer. */
function cible(type, r) {
    if (type === 'email') return r.adresse;
    if (type === 'discord') return 'discord.com';
    if (type === 'telegram') return `conversation ${r.conversation}`;
    try { const u = new URL(r.adresse); return type === 'ntfy' ? `${u.host}/${u.pathname.split('/').pop().slice(0, 3)}…` : u.host; } catch (e) { return ''; }
}

// ── Le message ──────────────────────────────────────────────
const base = () => (process.env.APP_URL || '').trim().replace(/\/+$/, '');
/** Un chemin du hub ne s'ouvre nulle part ailleurs : il lui faut l'adresse publique. */
function lienAbsolu(lien) {
    if (/^https?:\/\//.test(lien || '')) return lien;
    return base() && lien ? base() + '/' + String(lien).replace(/^\/+/, '') : null;
}
/** Une notification, ou plusieurs rassemblées en une. */
function composer(lot) {
    if (lot.length === 1) return { titre: String(lot[0].title || 'Inko').slice(0, 200), corps: String(lot[0].body || '').slice(0, 1500), lien: lienAbsolu(lot[0].link), type: lot[0].type || 'info' };
    const lignes = lot.slice(0, LIGNES).map((n) => `• ${String(n.body || n.title || '').slice(0, 160)}`);
    if (lot.length > LIGNES) lignes.push(`et ${lot.length - LIGNES} de plus`);
    return { titre: `${lot.length} nouveautés sur Inko`, corps: lignes.join('\n'), lien: lienAbsolu('/notifications.html'), type: 'groupe' };
}
/** La requête HTTP d'un canal (pure : testable sans réseau). */
function requete(type, r, m) {
    const texte = m.corps || m.titre;
    switch (type) {
        case 'discord': return { url: r.adresse, headers: {}, data: { username: 'Inko', allowed_mentions: { parse: [] }, embeds: [{ title: m.titre, description: m.corps || undefined, url: m.lien || undefined, color: 0xFF8C42 }] } };
        case 'telegram': return { url: `https://api.telegram.org/bot${r.jeton}/sendMessage`, headers: {}, data: { chat_id: r.conversation, text: [m.titre, m.corps, m.lien].filter(Boolean).join('\n'), link_preview_options: { is_disabled: true } } };
        // Les en-têtes HTTP ne portent que de l'ASCII : ntfy lit le titre encodé (RFC 2047).
        case 'ntfy': return { url: r.adresse, headers: { 'Content-Type': 'text/plain; charset=utf-8', Title: `=?UTF-8?B?${Buffer.from(m.titre).toString('base64')}?=`, Tags: 'books', ...(m.lien ? { Click: m.lien } : {}), ...(r.jeton ? { Authorization: 'Bearer ' + r.jeton } : {}) }, data: texte };
        case 'gotify': return { url: r.adresse, headers: { 'X-Gotify-Key': r.jeton }, data: { title: m.titre, message: texte, priority: 5, ...(m.lien ? { extras: { 'client::notification': { click: { url: m.lien } } } } : {}) } };
        default: return { url: r.adresse, headers: r.jeton ? { Authorization: 'Bearer ' + r.jeton } : {}, data: { title: m.titre, body: m.corps, link: m.lien, type: m.type, source: 'inko' } };
    }
}

// ── L'envoi ─────────────────────────────────────────────────
const LIBRES = new Set(['ntfy', 'gotify', 'webhook']);
const interne = (ip) => require('../controllers/image.controller')._internes.ipIsPrivate(ip);
const refusInterne = () => erreur('Cette adresse est sur le réseau du hub : demande à la personne qui le gère.', 403);
function sortie(type, url, admin) {
    if (!LIBRES.has(type)) return {};
    const hote = new URL(url).hostname.replace(/^\[|\]$/g, '');
    // Les services internes des hébergeurs (169.254…) ne sont jamais un canal.
    const interdite = admin ? (ip) => /^169\.254\.|^fe80|^::ffff:(?:169\.254\.|a9fe:)/i.test(ip) : interne;
    if (net.isIP(hote) ? interdite(hote) : !admin && /^localhost$|\.(?:local|internal|lan|home)$/i.test(hote)) throw refusInterne();
    return {
        proxy: false,
        lookup: (nom, options, rappel) => dns.lookup(nom, { ...options, all: true }, (e, adresses) => {
            if (e) return rappel(e);
            if (!adresses.length || adresses.some((a) => interdite(a.address))) return rappel(refusInterne());
            return options.all ? rappel(null, adresses) : rappel(null, adresses[0].address, adresses[0].family);
        }),
    };
}
async function appeler(type, /** @type {any} */ { url, headers, data }, admin, method = 'POST') {
    let r;
    try {
        r = await axios.request({ method, url, headers: { 'User-Agent': 'Inko', ...headers }, data, maxRedirects: 0, timeout: 10_000, maxContentLength: 512 * 1024, validateStatus: () => true, ...sortie(type, url, admin) });
    } catch (e) {
        const cause = e.expose ? e : e.cause && e.cause.expose ? e.cause : null;
        throw cause || erreur(`${NOMS[type]} est injoignable (${e.code || 'réseau'}).`, 502);
    }
    if (r.status >= 200 && r.status < 300) return r.data;
    throw erreur(motif(type, r), 502);
}
function motif(type, r) {
    const dit = String((r.data && (r.data.description || r.data.message || r.data.error)) || '');
    if (r.status === 429) return `${NOMS[type]} demande d’attendre un peu avant le prochain message.`;
    if (type === 'telegram') {
        if (r.status === 401 || r.status === 404) return 'Telegram ne reconnaît pas ce jeton.';
        if (/chat not found|blocked/i.test(dit)) return 'Telegram ne trouve pas la conversation : écris un message à ton robot, puis réessaie.';
    }
    if (type === 'discord' && [401, 404].includes(r.status)) return 'Discord ne connaît plus ce lien : le webhook a été supprimé.';
    if (r.status === 401 || r.status === 403) return `${NOMS[type]} refuse la clé.`;
    if (r.status >= 300 && r.status < 400) return `${NOMS[type]} redirige ailleurs : donne l’adresse finale.`;
    return `${NOMS[type]} a répondu par une erreur (${r.status}).`;
}
/** Envoie un message ; lève avec un motif lisible si rien n'est arrivé. */
async function envoyer(type, reglage, message, admin) {
    if (type === 'email') {
        if (!mailer.isConfigured()) throw erreur('Ce hub ne sait pas encore envoyer de courriels.', 503);
        try { await mailer.envoyer({ to: reglage.adresse, subject: message.titre, text: [message.corps, message.lien].filter(Boolean).join('\n\n') || message.titre }); }
        catch (e) { throw erreur(`Le courriel n’est pas parti (${e.code || 'refusé'}).`, 502); }
        return;
    }
    await appeler(type, requete(type, reglage, message), admin);
}
/** Telegram : la dernière personne qui a écrit au robot, si aucune conversation n'est donnée. */
async function trouverConversation(reglage) {
    const d = await appeler('telegram', { url: `https://api.telegram.org/bot${reglage.jeton}/getUpdates` }, false, 'GET');
    const recus = (Array.isArray(d && d.result) ? d.result : []).map((x) => (x.message || x.channel_post || x.my_chat_member || {}).chat).filter((c) => c && c.id);
    if (!recus.length) throw erreur('Ouvre ton robot dans Telegram, envoie-lui un message, puis réessaie.', 409);
    return String(recus[recus.length - 1].id);
}

// ── En base ─────────────────────────────────────────────────
const COLONNES = 'c.id, c.user_id, c.type, c.reglage, c.actif, c.erreur, c.envoye_at, u.role';
function lire(l) {
    let reglage = null;
    try { reglage = JSON.parse(coffre.decrypt(l.reglage)); } catch (e) { /* clé du hub changée : le canal est à refaire */ }
    return { id: l.id, type: l.type, reglage, admin: l.role === 'admin', actif: !!l.actif, erreur: reglage ? l.erreur : 'À refaire : la clé de ce hub a changé.', envoyeAt: l.envoye_at };
}
const enClair = (c) => ({ id: c.id, type: c.type, nom: NOMS[c.type], cible: c.reglage ? cible(c.type, c.reglage) : '', actif: c.actif, erreur: c.erreur || null, envoyeAt: c.envoyeAt });
async function canauxDe(userId, seulementActifs = false) {
    const [lignes] = await pool.query(`SELECT ${COLONNES} FROM notif_canaux c JOIN users u ON u.id = c.user_id WHERE c.user_id = ? ${seulementActifs ? 'AND c.actif = 1' : ''} ORDER BY c.id`, [userId]);
    return lignes.map(lire);
}
async function canalDe(userId, id) {
    const [[l]] = await pool.query(`SELECT ${COLONNES} FROM notif_canaux c JOIN users u ON u.id = c.user_id WHERE c.id = ? AND c.user_id = ?`, [id, userId]);
    if (!l) throw erreur('Canal introuvable.', 404);
    return lire(l);
}
const noter = (id, motifEchec) => pool.query(motifEchec ? 'UPDATE notif_canaux SET erreur = ? WHERE id = ?' : 'UPDATE notif_canaux SET erreur = NULL, envoye_at = CURRENT_TIMESTAMP WHERE id = ?', motifEchec ? [motifEchec.slice(0, 250), id] : [id]).catch(() => {});
async function envoyerEtNoter(c, message) {
    try {
        if (!c.reglage) throw erreur('À refaire : la clé de ce hub a changé.', 409);
        await envoyer(c.type, c.reglage, message, c.admin);
        await noter(c.id, null);
    } catch (e) { await noter(c.id, e.expose ? e.message : 'L’envoi a échoué.'); throw e; }
}

// ── Relayer ce qui arrive dans la cloche ────────────────────
const files = new Map();
function vider(id) {
    const f = files.get(id);
    if (!f) return Promise.resolve();
    files.delete(id);
    clearTimeout(f.minuteur);
    const lot = f.lot.sort((a, b) => a.rang - b.rang).map((x) => x.payload);
    return envoyerEtNoter(f.canal, composer(lot)).catch((e) => console.warn(`[notif] canal ${f.canal.type} :`, e.expose ? e.message : e.code || 'échec'));
}
// Trois nouveautés arrivent d'un coup et chacune cherche ses canaux en base :
// les réponses reviennent dans un autre ordre. Le rang est pris à l'arrivée.
let arrivees = 0;
async function relayer(userId, payload) {
    const arrivee = { payload: payload || {}, rang: ++arrivees };
    let canaux;
    try { canaux = await canauxDe(userId, true); } catch (e) { return; }   // table pas encore créée
    for (const c of canaux) {
        const f = files.get(c.id);
        if (f) { f.lot.push(arrivee); continue; }
        const minuteur = setTimeout(() => vider(c.id), ATTENTE[c.type] || ATTENTE.autres);
        minuteur.unref();
        files.set(c.id, { canal: c, lot: [arrivee], minuteur });
    }
}
const viderTout = () => Promise.all([...files.keys()].map(vider));

// ── Routes ──────────────────────────────────────────────────
const ESSAI = { titre: 'Inko est relié', corps: 'Tes notifications arriveront ici.', lien: null, type: 'essai' };
const servir = (f) => async (req, res, next) => {
    try { res.json(await f(req)); } catch (e) { if (e.expose) res.status(e.status).json({ error: e.message }); else next(e); }
};
const compteDe = async (req) => {
    const [[u]] = await pool.query('SELECT email, role FROM users WHERE id = ?', [req.user.id]);
    return { email: u ? u.email : '', admin: !!u && u.role === 'admin' };
};
const lister = servir(async (req) => {
    const compte = await compteDe(req);
    return { canaux: (await canauxDe(req.user.id)).map(enClair), max: MAX_CANAUX, courriel: { possible: mailer.isConfigured(), adresse: EMAIL.test(compte.email) ? compte.email : '', libre: compte.admin } };
});
const ajouter = servir(async (req) => {
    const saisie = req.body || {};
    if (!Object.hasOwn(LECTURES, saisie.type)) throw erreur('Choisis un canal.');
    const compte = await compteDe(req);
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM notif_canaux WHERE user_id = ?', [req.user.id]);
    if (n >= MAX_CANAUX) throw erreur(`${MAX_CANAUX} canaux au plus. Retires-en un d’abord.`, 409);
    const reglage = LECTURES[saisie.type](saisie, compte);
    if (saisie.type === 'telegram' && !reglage.conversation) reglage.conversation = await trouverConversation(reglage);
    // Rien n'est gardé tant qu'un message n'est pas arrivé.
    await envoyer(saisie.type, reglage, ESSAI, compte.admin);
    const [r] = await pool.query('INSERT INTO notif_canaux (user_id, type, reglage, envoye_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)', [req.user.id, saisie.type, coffre.encrypt(JSON.stringify(reglage))]);
    return { canal: enClair(await canalDe(req.user.id, r.insertId)) };
});
const essayer = servir(async (req) => { const c = await canalDe(req.user.id, req.params.id); await envoyerEtNoter(c, ESSAI); return { canal: enClair(await canalDe(req.user.id, c.id)) }; });
const regler = servir(async (req) => {
    const c = await canalDe(req.user.id, req.params.id);
    await pool.query('UPDATE notif_canaux SET actif = ? WHERE id = ?', [req.body.actif ? 1 : 0, c.id]);
    return { canal: enClair({ ...c, actif: !!req.body.actif }) };
});
const retirer = servir(async (req) => { const c = await canalDe(req.user.id, req.params.id); files.delete(c.id); await pool.query('DELETE FROM notif_canaux WHERE id = ?', [c.id]); return { ok: true }; });

module.exports = { relayer, viderTout, lister, ajouter, essayer, regler, retirer, _internes: { LECTURES, composer, requete, cible, motif, sortie, ATTENTE, files } };
