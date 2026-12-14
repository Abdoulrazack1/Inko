// ============================================================
// lib/journal.js — le journal du hub, une ligne JSON par événement (API-08)
// ------------------------------------------------------------
// Avant, le serveur écrivait `HH:MM:SS GET /api/...` sur la console, et
// les erreurs en texte libre à côté. Ni niveau, ni identifiant de
// requête, ni format machine. Quand quelque chose cassait chez un
// utilisateur, personne ne pouvait dire ce qui s'était passé : la
// console de l'application installée n'est visible de personne.
//
// Ce module :
//   · donne à chaque requête /api un identifiant (`X-Request-Id`, renvoyé
//     dans l'en-tête, et dans le corps des erreurs 5xx) ;
//   · écrit une ligne par requête et par erreur :
//       {t, niveau, rid, methode, route, statut, ms, user, message, code}
//     dans `journaux/inko.jsonl` (profil de l'utilisateur pour l'app
//     installée, voir lib/dossiers), avec rotation à 2 Mo — un fichier
//     précédent est gardé, jamais plus ;
//   · relit les dernières lignes pour le diagnostic des réglages
//     (GET /api/instance/journal, administrateur).
//
// Ce qu'une ligne de REQUÊTE ne contient pas : ni adresse complète
// (seulement le MOTIF de route, `/me/favorites/:mangaId`, comme les
// métriques), ni paramètres, ni corps, ni jeton. Une ligne d'ERREUR 5xx
// garde, elle, le message technique et le haut de la pile : c'est ce que
// la réponse au client ne dit plus (SEC-05), et le fichier reste sur la
// machine du hub, lisible par l'administrateur seulement.
//
// La console garde une ligne lisible par requête, comme avant, avec
// l'identifiant en plus.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TAILLE_MAX = 2 * 1024 * 1024;
const NIVEAUX = { debug: 10, info: 20, avert: 30, erreur: 40 };
const RID_ENTRANT = /^[A-Za-z0-9._-]{8,64}$/;

let dossier = null;      // résolu au premier usage (les tests changent l'env)
let fd = null;           // descripteur ouvert en ajout
let taille = 0;

function fichier() { return path.join(dossier, 'inko.jsonl'); }
function precedent() { return path.join(dossier, 'inko.1.jsonl'); }

/** Le dossier du journal, ou null quand l'écriture est coupée (tests). */
function dossierJournal() {
    if (process.env.INKO_LOG_DIR) return process.env.INKO_LOG_DIR;
    if (process.env.NODE_ENV === 'test') return null;
    return require('./dossiers').dossierDonnees('journaux', 'INKO_LOG_DIR');
}

// Écriture SYNCHRONE sur un descripteur gardé ouvert : une ligne fait une
// centaine d'octets, et la rotation doit fermer le fichier AVANT de le
// renommer — Windows refuse de renommer un fichier encore ouvert, ce
// qu'un flux asynchrone ne garantit pas.
function ouvrir() {
    if (fd !== null) return fd;
    const d = dossierJournal();
    if (!d) return null;
    try {
        fs.mkdirSync(d, { recursive: true });
        dossier = d;
        try { taille = fs.statSync(fichier()).size; } catch (e) { taille = 0; }
        fd = fs.openSync(fichier(), 'a');
    } catch (e) { fd = null; }
    return fd;
}

function fermer() {
    if (fd === null) return;
    try { fs.closeSync(fd); } catch (e) { /* déjà fermé */ }
    fd = null;
}

function tourner() {
    fermer();
    try {
        fs.rmSync(precedent(), { force: true });
        fs.renameSync(fichier(), precedent());
        taille = 0;
    } catch (e) { /* on repartira sur le même fichier */ }
    ouvrir();
}

/** Coupe les champs longs : un message d'erreur n'a pas besoin de 10 Ko. */
function borner(v) {
    if (typeof v !== 'string') return v;
    return v.length > 2000 ? v.slice(0, 2000) + '…' : v;
}

/**
 * Écrit une ligne. `champs` : rid, route, statut, ms, user, code, pile…
 * Les valeurs vides (undefined, null, '') sont omises.
 */
function ecrire(niveau, message, champs = {}) {
    const ligne = { t: new Date().toISOString(), niveau: NIVEAUX[niveau] ? niveau : 'info' };
    if (message) ligne.message = borner(String(message));
    for (const [k, v] of Object.entries(champs)) if (v !== undefined && v !== null && v !== '') ligne[k] = borner(v);
    if (ouvrir() === null) return ligne;
    const texte = JSON.stringify(ligne) + '\n';
    // Disque plein, dossier retiré : le journal se tait, le hub continue.
    try { fs.writeSync(fd, texte); } catch (e) { fermer(); return ligne; }
    taille += Buffer.byteLength(texte);
    if (taille > TAILLE_MAX) tourner();
    return ligne;
}

/** Un identifiant reçu d'un relais est repris s'il est sage ; sinon on en crée un. */
function identifiant(entrant) {
    return typeof entrant === 'string' && RID_ENTRANT.test(entrant) ? entrant : crypto.randomBytes(6).toString('hex');
}

/** Le motif de la route, jamais l'adresse réelle (ni identifiant de série, ni recherche). */
function motif(req) {
    return req.route && req.route.path ? (req.baseUrl || '') + String(req.route.path) : 'hors_route';
}

/** Middleware : à monter avant les routes /api. */
function requete(req, res, next) {
    if (!req.path.startsWith('/api/')) return next();
    const t0 = process.hrtime.bigint();
    req.rid = identifiant(req.get('X-Request-Id'));
    res.setHeader('X-Request-Id', req.rid);
    console.log(`${new Date().toISOString().slice(11, 19)} ${req.method} ${req.path.replace(/[\r\n]/g, '')} [${req.rid}]`);
    res.on('finish', () => {
        const statut = res.statusCode;
        ecrire(statut >= 500 ? 'erreur' : statut >= 400 ? 'avert' : 'info', null, {
            rid: req.rid,
            methode: req.method,
            route: motif(req),
            statut,
            ms: Math.round(Number(process.hrtime.bigint() - t0) / 1e5) / 10,
            user: req.user && req.user.id,
        });
    });
    next();
}

/**
 * Les `n` dernières lignes (les plus récentes d'abord), du fichier courant
 * puis du précédent. `niveau` : niveau minimal (« avert » pour ne lire que
 * les problèmes).
 */
function lire({ n = 100, niveau = 'debug' } = {}) {
    const d = dossierJournal();
    if (!d) return [];
    const min = NIVEAUX[niveau] || 0;
    const sortie = [];
    for (const f of [path.join(d, 'inko.jsonl'), path.join(d, 'inko.1.jsonl')]) {
        let lignes;
        try { lignes = fs.readFileSync(f, 'utf8').split('\n'); } catch (e) { continue; }
        for (let i = lignes.length - 1; i >= 0 && sortie.length < n; i--) {
            if (!lignes[i]) continue;
            try {
                const l = JSON.parse(lignes[i]);
                if ((NIVEAUX[l.niveau] || 0) >= min) sortie.push(l);
            } catch (e) { /* ligne coupée par un arrêt brutal */ }
        }
        if (sortie.length >= n) break;
    }
    return sortie;
}

/** GET /api/instance/journal?n=100&niveau=avert */
function servir(req, res) {
    const n = Math.min(500, Math.max(1, parseInt(req.query.n, 10) || 100));
    const niveau = NIVEAUX[req.query.niveau] ? req.query.niveau : 'debug';
    res.json({ lignes: lire({ n, niveau }) });
}

/** Pour les tests : ferme le fichier et oublie le dossier. */
function _reinitialiser() { fermer(); dossier = null; taille = 0; }

module.exports = { dossierJournal, ecrire, requete, lire, servir, identifiant, motif, _internes: { _reinitialiser, TAILLE_MAX, borner } };
