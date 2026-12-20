// ============================================================
// lib/plantages.js — les plantages du hub, gardés sur la machine (HUB-09)
// ------------------------------------------------------------
// Une exception non rattrapée arrête le hub (app.js). Le journal la
// raconte au milieu de milliers de lignes de requêtes, et il tourne à
// 2 Mo : au redémarrage suivant, l'explication peut déjà être partie.
//
// Ici, chaque plantage (ou promesse rejetée sans traitement) ajoute une
// ligne JSON à `journaux/plantages.jsonl` : date, type, message, haut de
// la pile, version. Cinquante au plus. L'écriture est SYNCHRONE : dans
// `uncaughtException`, le processus s'arrête juste après.
//
// RIEN N'EST ENVOYÉ. L'administrateur les lit dans Système, et décide
// seul de les copier dans un signalement. Le message peut contenir un
// chemin de fichier : il ne quitte pas la machine sans ce geste.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');

const MAX = 50;

function fichier() {
    const d = require('./journal').dossierJournal();
    return d ? path.join(d, 'plantages.jsonl') : null;
}

function version() {
    try { return require('../../package.json').version; } catch (e) { return null; }
}

/** Une ligne de plantage, bornée. */
function ligne(type, err, maintenant = new Date()) {
    const e = err instanceof Error ? err : new Error(String(err));
    return {
        t: maintenant.toISOString(), type,
        message: String(e.message || '').slice(0, 500),
        pile: String(e.stack || '').split('\n').slice(1, 9).map((l) => l.trim()).join('\n').slice(0, 1500),
        version: version(), node: process.version,
    };
}

/** Lit les plantages, du plus récent au plus ancien. */
function lire(f = fichier()) {
    if (!f) return [];
    let texte = '';
    try { texte = fs.readFileSync(f, 'utf8'); } catch (e) { return []; }
    const out = [];
    for (const l of texte.split('\n')) {
        if (!l.trim()) continue;
        try { out.push(JSON.parse(l)); } catch (e) { /* ligne tronquée par un arrêt brutal */ }
    }
    return out.reverse();
}

/** Ajoute un plantage ; garde les MAX derniers. Ne lève jamais. */
function noter(type, err, f = fichier()) {
    if (!f) return false;
    try {
        fs.mkdirSync(path.dirname(f), { recursive: true });
        const garde = lire(f).reverse().slice(-(MAX - 1));
        garde.push(ligne(type, err));
        fs.writeFileSync(f, garde.map((x) => JSON.stringify(x)).join('\n') + '\n');
        return true;
    } catch (e) { return false; }
}

function effacer(f = fichier()) {
    if (!f) return;
    try { fs.unlinkSync(f); } catch (e) { /* déjà absent */ }
}

// ── Routes (administrateur) ──
function servir(req, res) { res.json({ plantages: lire() }); }
function vider(req, res) { effacer(); res.json({ ok: true }); }

module.exports = { MAX, ligne, lire, noter, effacer, servir, vider };
