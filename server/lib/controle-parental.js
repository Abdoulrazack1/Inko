// lib/controle-parental.js — profils enfants (CPT-11)
// ------------------------------------------------------------
// Un administrateur fait d'un compte un profil enfant : une classification
// maximale, les sources permises, les heures où la lecture est ouverte, et un
// code pour quitter ce profil sur un appareil partagé (« Qui lit ? »).
//
// Tout est appliqué ICI, côté serveur, sur les routes qui relaient les
// sources. Masquer à l'écran ne suffirait pas : une adresse tapée à la main
// passerait. L'écran se contente d'expliquer ce qui est refusé.
//
// Les sources ne classent pas toutes leurs œuvres. Une œuvre sans
// classification passe, sauf si sa source se déclare elle-même pour adultes :
// la liste des sources permises est donc le vrai garde-fou, et l'écran de
// réglage le dit.
'use strict';
const { pool } = require('../config/db');
const { calme, heureLocale, fuseauValide } = require('./notif-horaires');

const NIVEAUX = ['enfant', 'ado', 'tous'];
const ADULTE = /^(erotica|pornographic|adult|hentai|nsfw|smut)$/i;
const SUGGESTIF = /^(suggestive|ecchi|mature)$/i;
const TAGS_ADULTES = /^(hentai|smut|adult|pornographic|erotica)$/i;
const TAGS_SUGGESTIFS = /^(ecchi|mature|suggestive|gore)$/i;
const plageValide = (p) => (/^([01]?\d|2[0-3])-([01]?\d|2[0-4])$/.test(p || '') ? p : null);

const cache = new Map();   // userId → { v, t }
const DUREE = 15000;
let nbEnfants = { v: null, t: 0 };

function oublier(userId) { cache.delete(userId); nbEnfants = { v: null, t: 0 }; }

function lireLigne(r) {
    if (!r) return null;
    let sources = null;
    try { sources = r.sources ? JSON.parse(r.sources) : null; } catch (e) { sources = null; }
    return {
        classification: NIVEAUX.includes(r.classification) ? r.classification : 'enfant',
        sources: Array.isArray(sources) ? sources.map(String) : null,
        plage: plageValide(r.plage),
        fuseau: fuseauValide(r.fuseau) || null,
        codeHash: r.code_hash,
    };
}

/** Les restrictions d'un compte, ou null. Lues au plus toutes les 15 s. */
async function de(userId) {
    if (!userId) return null;
    const c = cache.get(userId);
    if (c && Date.now() - c.t < DUREE) return c.v;
    let v = null;
    try {
        const [[r]] = await pool.query('SELECT * FROM controle_parental WHERE user_id = ?', [userId]);
        v = lireLigne(r);
    } catch (e) { v = null; }   // migration pas encore passée
    cache.set(userId, { v, t: Date.now() });
    return v;
}

async function enfantsExistent() {
    if (nbEnfants.v != null && Date.now() - nbEnfants.t < DUREE) return nbEnfants.v > 0;
    let n = 0;
    try { [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM controle_parental'); } catch (e) { n = 0; }
    nbEnfants = { v: Number(n) || 0, t: Date.now() };
    return nbEnfants.v > 0;
}

/** La plage « 8-20 » ouvre de 8 h à 20 h. On réutilise le calcul des heures calmes, inversé. */
function ouvert(c, date = new Date()) {
    if (!c || !c.plage) return true;
    const [d, f] = c.plage.split('-').map(Number);
    if (d === f % 24) return true;
    const h = heureLocale(date, c.fuseau);
    return calme(`${d}-${f % 24}`, h);
}

function sourcePermise(c, src) {
    if (!c) return true;
    if (!src) return false;
    if (c.classification !== 'tous' && src.nsfw) return false;
    return !c.sources || c.sources.includes(String(src.id));
}

/** Une œuvre (carte de liste ou fiche) que ce profil peut voir. */
function oeuvrePermise(c, m) {
    if (!c || c.classification === 'tous') return true;
    if (!m || typeof m !== 'object') return true;
    const note = String(m.contentRating || '').trim();
    const tags = (Array.isArray(m.tags) ? m.tags : []).map((t) => String(t && t.name ? t.name : t).trim());
    if (ADULTE.test(note) || tags.some((t) => TAGS_ADULTES.test(t))) return false;
    if (c.classification === 'enfant' && (SUGGESTIF.test(note) || tags.some((t) => TAGS_SUGGESTIFS.test(t)))) return false;
    return true;
}

function heureTexte(h) { return `${h % 24} h`; }
function messageFerme(c) {
    const [d, f] = c.plage.split('-').map(Number);
    return `La lecture est ouverte de ${heureTexte(d)} à ${heureTexte(f)} sur ce profil.`;
}

module.exports = { de, oublier, enfantsExistent, ouvert, sourcePermise, oeuvrePermise, messageFerme, lireLigne, plageValide, NIVEAUX };
