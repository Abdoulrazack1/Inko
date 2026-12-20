// lib/frequences-categories.js — MAJ-04 : à quel rythme vérifier chaque catégorie
'use strict';
const { pool } = require('../config/db');

const CHOIX = [0, 24, 72, 168];   // heures ; 0 = jamais. Absente : le rythme du compte.
const MAX = 200;

function normaliser(v) {
    const out = {};
    if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
    for (const [nom, h] of Object.entries(v).slice(0, MAX)) {
        if (nom && nom.length <= 64 && nom !== '__proto__' && CHOIX.includes(Number(h)) && h !== null && h !== '') out[nom] = Number(h);
    }
    return out;
}
function lire(colonne) {
    try { return normaliser(JSON.parse(colonne || '{}')); } catch (e) { return {}; }
}
const ecrire = (v) => { const p = normaliser(v); return Object.keys(p).length ? JSON.stringify(p) : null; };

async function duCompte(uid) {
    try { return lire((await pool.query('SELECT notif_categories AS c FROM users WHERE id = ?', [uid]))[0][0]?.c); }
    catch (e) { return {}; }   // migration 34 pas encore passée
}

/** Un bouton « Vérifier » passe outre le rythme, pas outre « jamais ». */
function aVerifier(f, parCategorie, { tacheDeFond = false, maintenant = Date.now() } = {}) {
    const h = f.category && Object.hasOwn(parCategorie, f.category) ? parCategorie[f.category] : null;
    if (h === null) return true;
    if (h === 0) return false;
    // Une heure de marge : le passage suivant tombe rarement à la minute près.
    return !tacheDeFond || !f.checked_at || maintenant - new Date(f.checked_at).getTime() >= (h - 1) * 3600000;
}

/** Une catégorie renommée garde son rythme ; supprimée, elle l'oublie. */
async function renommer(uid, ancien, nouveau) {
    const p = await duCompte(uid);
    if (!Object.hasOwn(p, ancien)) return;
    const h = p[ancien];
    delete p[ancien];
    // Même garde que `normaliser` : un nom de catégorie ne touche jamais au prototype.
    if (nouveau && nouveau !== '__proto__' && nouveau !== 'constructor' && nouveau !== 'prototype' && !Object.hasOwn(p, nouveau)) p[nouveau] = h;
    await pool.query('UPDATE users SET notif_categories = ? WHERE id = ?', [ecrire(p), uid]);
}

module.exports = { CHOIX, normaliser, lire, ecrire, duCompte, aVerifier, renommer };
