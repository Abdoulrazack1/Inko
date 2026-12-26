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
// Ce qui est permis est écrit dans web/assets/js/parental-regles.js.
'use strict';
const { pool } = require('../config/db');
const { heureLocale, fuseauValide } = require('./notif-horaires');
const Regles = require('./du-site')('assets/js/parental-regles.js');   // les mêmes que le téléphone sans PC

const { NIVEAUX, plageValide, ouvertA, sourcePermise, oeuvrePermise, messageFerme } = Regles;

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

const ouvert = (c, date = new Date()) => !c || !c.plage || ouvertA(c, heureLocale(date, c.fuseau));

module.exports = { de, oublier, enfantsExistent, ouvert, sourcePermise, oeuvrePermise, messageFerme, lireLigne, plageValide, NIVEAUX };
