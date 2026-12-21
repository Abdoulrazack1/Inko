// ============================================================
// lib/reglages-sources.js — les réglages propres à chaque source (SRC-04)
// ------------------------------------------------------------
// Deux familles, rangées au même endroit :
//
//   · ceux que l'EXTENSION déclare dans `settings` (langues, qualité…).
//     Le hub ne les interprète pas : il les valide contre la déclaration,
//     les garde, et les remet à l'extension par `configure(valeurs)` — au
//     chargement puis à chaque changement. Une extension signée n'a donc
//     rien à lire sur le disque ;
//   · ceux que le HUB offre à toutes les sources : le rythme de
//     vérification des nouveaux chapitres (`_frequence`).
//
// Le « miroir » est l'adresse de SRC-05 (reseau-sortant.js) ; aucune
// source livrée ne demande d'identifiants, le contrat n'en propose donc pas.
// Les valeurs valent pour toute l'instance : seul un administrateur les
// change.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');

/** Rythme de vérification, en heures ; null = comme d'habitude, 0 = jamais. */
const FREQUENCES = [
    { valeur: '', libelle: 'Comme d’habitude' },
    { valeur: '24', libelle: 'Une fois par jour au plus' },
    { valeur: '72', libelle: 'Tous les trois jours au plus' },
    { valeur: '168', libelle: 'Une fois par semaine au plus' },
    { valeur: '0', libelle: 'Jamais' },
];
const REGLAGE_FREQUENCE = Object.freeze({
    cle: '_frequence', type: 'select', libelle: 'Vérifier les nouveaux chapitres',
    aide: 'Pour une source lente ou qui limite les requêtes, espacer les vérifications la ménage.',
    options: FREQUENCES, defaut: '',
});

let cache = null;
function fichier() {
    return path.join(require('./dossiers').dossierDonnees('reglages', 'INKO_REGLAGES_DIR'), 'sources.json');
}
function lireTout() {
    if (cache) return cache;
    try {
        const j = JSON.parse(fs.readFileSync(fichier(), 'utf8'));
        cache = j && typeof j === 'object' && !Array.isArray(j) ? j : {};
    } catch (e) { cache = {}; }
    return cache;
}
function ecrireTout(tout) {
    const f = fichier();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + '.tmp', JSON.stringify(tout, null, 2), { mode: 0o600 });
    fs.renameSync(f + '.tmp', f);
    cache = tout;
}

const texte = (v, max) => String(v == null ? '' : v).slice(0, max);

/**
 * Les réglages qu'une extension déclare, ramenés à une forme sûre. Une
 * déclaration mal formée est ignorée, jamais fatale : la source marche
 * comme avant, sans réglage.
 */
function declares(src) {
    const out = [];
    for (const r of Array.isArray(src && src.settings) ? src.settings.slice(0, 20) : []) {
        if (!r || typeof r !== 'object' || !/^[a-z][a-z0-9_]{0,39}$/i.test(r.key || '')) continue;
        const base = { cle: r.key, libelle: texte(r.label || r.key, 80), aide: texte(r.help, 200) };
        if (r.type === 'toggle') {
            out.push({ ...base, type: 'toggle', defaut: !!r.default });
        } else if (r.type === 'select' && Array.isArray(r.options) && r.options.length) {
            const options = r.options.slice(0, 30)
                .map((o) => (o && typeof o === 'object' ? { valeur: texte(o.value, 80), libelle: texte(o.label ?? o.value, 80) } : { valeur: texte(o, 80), libelle: texte(o, 80) }));
            const defaut = options.some((o) => o.valeur === String(r.default ?? '')) ? String(r.default ?? '') : options[0].valeur;
            out.push({ ...base, type: 'select', options, defaut });
        }
    }
    return out;
}

/** Tout ce qui se règle pour cette source, réglages du hub compris. */
function schema(src) {
    return [...declares(src), REGLAGE_FREQUENCE];
}

function valeurPour(r, v) {
    if (r.type === 'toggle') return typeof v === 'boolean' ? v : undefined;
    if (r.type === 'select') {
        const s = v == null ? '' : String(v);
        return r.options.some((o) => o.valeur === s) ? s : undefined;
    }
    return undefined;
}

/** Les valeurs en vigueur : celles enregistrées, à défaut celles par défaut. */
function valeurs(src) {
    const gardees = lireTout()[src.id] || {};
    const out = {};
    for (const r of schema(src)) {
        const v = valeurPour(r, gardees[r.cle]);
        out[r.cle] = v === undefined ? r.defaut : v;
    }
    return out;
}

/** Ce que l'extension reçoit : ses propres réglages, sans ceux du hub. */
function pourExtension(src) {
    const v = valeurs(src);
    return Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith('_')));
}

/** Remet ses réglages à l'extension. Une extension qui plante ici ne casse rien. */
function appliquer(src) {
    if (!src || typeof src.configure !== 'function') return;
    try { src.configure(pourExtension(src)); } catch (e) { console.warn(`[reglages] ${src.id} : ${e.message}`); }
}

function erreur(message) { const e = new Error(message); e.status = 400; return e; }

/** Enregistre ce qui a été envoyé ; une valeur hors de la déclaration est refusée. */
function enregistrer(src, corps) {
    const s = schema(src);
    const neuf = { ...(lireTout()[src.id] || {}) };
    for (const [cle, v] of Object.entries(corps && typeof corps === 'object' ? corps : {})) {
        const r = s.find((x) => x.cle === cle);
        if (!r) continue;
        const ok = valeurPour(r, v);
        if (ok === undefined) throw erreur(`Valeur refusée pour « ${r.libelle} »`);
        if (ok === r.defaut) delete neuf[r.cle]; else neuf[r.cle] = ok;   // la clé déclarée, pas celle reçue
    }
    const tout = { ...lireTout() };
    if (Object.keys(neuf).length) tout[src.id] = neuf; else delete tout[src.id];
    ecrireTout(tout);
    appliquer(src);
    return valeurs(src);
}

/** Le rythme de vérification d'une source, en heures ; null = comme d'habitude. */
function frequence(sourceId) {
    const v = (lireTout()[sourceId] || {})._frequence;
    return FREQUENCES.some((f) => f.valeur === v) && v !== '' ? Number(v) : null;
}

/** La tâche de fond passe-t-elle sur cette série ? Un bouton passe outre le rythme, pas outre « jamais ». */
function aVerifier(f, { tacheDeFond = false, maintenant = Date.now() } = {}) {
    const h = frequence(f.source);
    if (h === null) return true;
    if (h === 0) return false;
    return !tacheDeFond || !f.checked_at || maintenant - new Date(f.checked_at).getTime() >= (h - 1) * 3600000;
}

/** Une empreinte courte des réglages, pour les clés de cache qui en dépendent. */
function empreinte(src) {
    const v = pourExtension(src);
    return Object.keys(v).length ? JSON.stringify(v) : '';
}

function _reinitialiser() { cache = null; }

module.exports = { schema, valeurs, enregistrer, appliquer, frequence, aVerifier, empreinte, declares, _reinitialiser };
