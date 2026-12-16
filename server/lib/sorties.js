// ============================================================
// lib/sorties.js — ce qui sort de la machine (CNF-06)
// ------------------------------------------------------------
// « Inko ne contacte que tes sources » était une promesse écrite dans la page
// de confidentialité. Ce module en fait un relevé : chaque hôte que le hub
// contacte, combien de fois, quand pour la dernière fois, et si le dernier
// appel a abouti. Et un interrupteur par hôte : un hôte coupé n'est plus
// contacté du tout, la requête échoue avant de partir.
//
// Où l'on écoute, pour ne rien manquer sans toucher aux extensions (signées) :
//   · `http`/`https` — le canal de diagnostic `http.client.request.start`
//     voit partir chaque requête Node, quel que soit le client (axios, les
//     SDK, `https.get`). Une requête vers un hôte coupé y est détruite.
//   · `fetch` (undici) — le canal `undici:request:create`, même chose.
//   · `curl` — plusieurs extensions passent par `curl` pour l'empreinte TLS.
//     `execFile('curl', …)` est enveloppé : on lit l'adresse dans les
//     arguments, et un hôte coupé rend une erreur sans lancer le processus.
//
// Ce qui est retenu : le NOM D'HÔTE, jamais l'adresse complète (le chemin
// dirait quelle œuvre on lit). Les adresses locales (127.0.0.1, ::1,
// localhost) ne sont pas des sorties et ne sont pas comptées.
//
// Les hôtes coupés sont gardés dans `reglages/hotes-coupes.json` : ils
// survivent au redémarrage. Le relevé, lui, vit en mémoire depuis le
// démarrage, ce que la page dit.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const dc = require('diagnostics_channel');

const LOCAUX = new Set(['127.0.0.1', '::1', 'localhost', '[::1]', '0.0.0.0']);
const MAX_HOTES = 500;

/** @type {Map<string, { hote: string, premier: string, dernier: string, appels: number, echecs: number, dernierStatut: number|string|null }>} */
const releve = new Map();
let coupes = null;            // Set, lu au premier usage (les tests changent l'env)
let installe = false;
const demarre = new Date().toISOString();

function fichier() {
    return path.join(require('./dossiers').dossierDonnees('reglages', 'INKO_REGLAGES_DIR'), 'hotes-coupes.json');
}
function lireCoupes() {
    if (coupes) return coupes;
    try { coupes = new Set(JSON.parse(fs.readFileSync(fichier(), 'utf8')).filter((h) => typeof h === 'string')); }
    catch (e) { coupes = new Set(); }
    return coupes;
}
function ecrireCoupes() {
    const f = fichier();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = f + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify([...lireCoupes()].sort(), null, 2));
    fs.renameSync(tmp, f);
}

/** « https://Img.Exemple.com:443/a?b » → « img.exemple.com ». */
function hoteDe(adresse) {
    try {
        const h = new URL(String(adresse)).hostname.toLowerCase();
        return h.replace(/^\[|\]$/g, '') || null;
    } catch (e) { return null; }
}
function estLocal(hote) {
    return !hote || LOCAUX.has(hote) || /^127\./.test(hote);
}

/** Un hôte est coupé s'il l'est lui-même ou si l'un de ses domaines parents l'est. */
function estCoupe(hote) {
    if (!hote) return false;
    const c = lireCoupes();
    if (!c.size) return false;
    const parts = String(hote).toLowerCase().split('.');
    for (let i = 0; i < parts.length - 1; i++) if (c.has(parts.slice(i).join('.'))) return true;
    return false;
}

function noter(hote, { statut = null, echec = false } = {}) {
    if (estLocal(hote)) return;
    const maintenant = new Date().toISOString();
    let e = releve.get(hote);
    if (!e) {
        if (releve.size >= MAX_HOTES) return;     // borne : un relevé n'est pas une fuite de mémoire
        e = { hote, premier: maintenant, dernier: maintenant, appels: 0, echecs: 0, dernierStatut: null };
        releve.set(hote, e);
    }
    e.appels++;
    e.dernier = maintenant;
    if (statut !== null) e.dernierStatut = statut;
    if (echec) e.echecs++;
}
function noterIssue(hote, { statut = null, echec = false } = {}) {
    const e = releve.get(hote);
    if (!e) return;
    if (statut !== null) e.dernierStatut = statut;
    if (echec) e.echecs++;
}

function erreurCoupe(hote) {
    const err = new Error(`Hôte coupé dans « Ce qui sort de ta machine » : ${hote}`);
    err.code = 'HOTE_COUPE';
    err.status = 403;
    return err;
}

function installer() {
    if (installe) return;
    installe = true;

    // Derrière un proxy, `request.host` est celui du PROXY : la cible est
    // dans le chemin (« http://site/… ») ou, pour un tunnel, « site:443 ».
    const hoteRequete = (request) => {
        const p = String(request.path || '');
        if (request.method === 'CONNECT') return p.replace(/:\d+$/, '').toLowerCase();
        if (/^https?:\/\//i.test(p)) return hoteDe(p);
        return String(request.host || request.getHeader?.('host') || '').replace(/:\d+$/, '').toLowerCase();
    };
    const enCours = new WeakMap();      // requête → hôte : une issue par appel compté, jamais deux
    dc.subscribe('http.client.request.start', ({ request }) => {
        const hote = hoteRequete(request);
        if (estLocal(hote)) return;
        if (estCoupe(hote)) {
            noter(hote, { statut: 'coupé' });
            request.destroy(erreurCoupe(hote));
            return;
        }
        noter(hote);
        enCours.set(request, hote);
    });
    dc.subscribe('http.client.response.finish', ({ request, response }) => {
        const hote = enCours.get(request);
        if (!hote) return;
        enCours.delete(request);
        noterIssue(hote, { statut: response.statusCode, echec: response.statusCode >= 400 });
    });
    dc.subscribe('http.client.request.error', ({ request }) => {
        const hote = enCours.get(request);
        if (!hote) return;
        enCours.delete(request);
        noterIssue(hote, { statut: 'échec', echec: true });
    });
    dc.subscribe('undici:request:create', ({ request }) => {
        const hote = hoteDe(request.origin);
        if (estLocal(hote)) return;
        if (estCoupe(hote)) {
            noter(hote, { statut: 'coupé' });
            try { request.abort?.(erreurCoupe(hote)); } catch (e) { /* requête déjà partie */ }
            return;
        }
        noter(hote);
    });

    // curl : l'adresse est le premier argument qui ressemble à une URL.
    const cp = require('child_process');
    const execFileOrigine = cp.execFile;
    cp.execFile = function (fichierExe, args, ...reste) {
        if (fichierExe === 'curl' && Array.isArray(args)) {
            // SRC-05 : un site qui a déménagé est appelé à sa nouvelle adresse.
            const reecrire = require('./reseau-sortant').reecrire;
            args = args.map((a) => (/^https?:\/\//i.test(String(a)) ? reecrire(String(a)) : a));
            const url = args.find((a) => /^https?:\/\//i.test(String(a)));
            const hote = hoteDe(url);
            if (hote && !estLocal(hote)) {
                if (estCoupe(hote)) {
                    noter(hote, { statut: 'coupé' });
                    const rappel = reste.find((r) => typeof r === 'function');
                    if (rappel) process.nextTick(rappel, erreurCoupe(hote), '', '');
                    return null;
                }
                noter(hote);
                // CNF-07 : le chemin choisi pour cet hôte (proxy, direct, DNS chiffré).
                args = [...require('./reseau-sortant').argumentsCurl(url), ...args];
                const i = reste.findIndex((r) => typeof r === 'function');
                if (i !== -1) {
                    const rappel = reste[i];
                    reste[i] = (err, ...sorties) => { noterIssue(hote, { echec: !!err, statut: err ? 'échec' : 'ok' }); rappel(err, ...sorties); };
                }
            }
        }
        return execFileOrigine.call(this, fichierExe, args, ...reste);
    };
}

/** Le relevé, du plus récent au plus ancien, avec l'état de l'interrupteur. */
function liste() {
    const c = lireCoupes();
    const lignes = [...releve.values()].map((e) => ({ ...e, coupe: estCoupe(e.hote) }));
    // Un hôte coupé AVANT ce démarrage n'a pas d'appel à montrer, mais doit
    // rester visible : c'est là qu'on le rallume.
    for (const h of c) if (!releve.has(h)) lignes.push({ hote: h, premier: null, dernier: null, appels: 0, echecs: 0, dernierStatut: null, coupe: true });
    lignes.sort((a, b) => String(b.dernier || '').localeCompare(String(a.dernier || '')) || a.hote.localeCompare(b.hote));
    return { depuis: demarre, hotes: lignes };
}

const HOTE_VALIDE = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
function basculer(hote, couper) {
    const h = String(hote || '').trim().toLowerCase();
    if (!HOTE_VALIDE.test(h)) { const e = new Error('Nom d’hôte invalide'); e.status = 400; throw e; }
    const c = lireCoupes();
    if (couper) c.add(h); else c.delete(h);
    ecrireCoupes();
    return { hote: h, coupe: c.has(h) };
}

// ── Routes ─────────────────────────────────────────────────
function servirListe(req, res) {
    res.json(liste());
}
function servirBascule(req, res, next) {
    try { res.json(basculer(req.params.hote, !!(req.body && req.body.coupe))); }
    catch (e) { if (e.status === 400) res.status(400).json({ error: e.message }); else next(e); }
}

function _reinitialiser() { releve.clear(); coupes = null; }

module.exports = { installer, noter, liste, basculer, estCoupe, hoteDe, servirListe, servirBascule, _reinitialiser };
