// ============================================================
// lib/listes-cache.js — les listes de catalogue servies sans attendre (API-03)
// ------------------------------------------------------------
// `/mangas/popular` et `/mangas/latest` n'avaient AUCUN cache : chaque
// affichage de l'accueil ou du catalogue attendait la source. Mesuré par la
// sonde `api-contrat` : 17 s pour les populaires de WeebCentral, 7,5 s pour
// les nouveautés. Et quand la source tombait, l'accueil tombait avec elle.
//
// Ces listes changent à l'échelle de l'heure. D'où « stale-while-revalidate » :
//
//   · fraîche (moins de 15 min) : servie telle quelle ;
//   · périmée (jusqu'à 24 h)    : servie TOUT DE SUITE, et rafraîchie en
//                                 arrière-plan pour la prochaine fois ;
//   · absente                   : on attend la source, une seule fois même si
//                                 dix onglets demandent en même temps.
//
// Une source en panne ne vide donc plus l'accueil : la dernière liste connue
// reste servie (et marquée comme telle) tant qu'elle a moins de 24 h.
//
// Une copie sur disque survit au redémarrage — l'app de bureau redémarre à
// chaque session, et c'est justement au démarrage que l'accueil s'affiche.
// Une liste VIDE n'est jamais gardée : c'est un signal de panne (SRC-02), pas
// un résultat à resservir.
// ============================================================
'use strict';

const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const BoundedCache = require('./bounded-cache');

const FRAIS_MS = Number(process.env.LIST_FRESH_MS || 15 * 60 * 1000);
const GARDE_MS = Number(process.env.LIST_STALE_MS || 24 * 3600 * 1000);
const FICHIERS_MAX = 400;

const memoire = new BoundedCache({ max: 300, ttl: GARDE_MS });
const enVol = new Map();

function dossier() {
    if (process.env.LIST_CACHE_DIR) return process.env.LIST_CACHE_DIR;
    const base = process.env.APPDATA || path.join(os.homedir(), '.config');
    return path.join(base, 'Inko', 'cache-listes');
}
const fichierDe = (cle) => path.join(dossier(), crypto.createHash('sha1').update(cle).digest('hex') + '.json');
const disqueActif = () => process.env.NODE_ENV !== 'test' || !!process.env.LIST_CACHE_DIR;

async function lireDisque(cle, garde) {
    if (!disqueActif()) return null;
    try {
        const e = JSON.parse(await fsp.readFile(fichierDe(cle), 'utf8'));
        if (e && e.cle === cle && Date.now() - e.t < garde) return { t: e.t, v: e.v };
    } catch (e) { /* absente ou illisible : comme si rien */ }
    return null;
}

async function ecrireDisque(cle, entree) {
    if (!disqueActif()) return;
    try {
        await fsp.mkdir(dossier(), { recursive: true });
        await fsp.writeFile(fichierDe(cle), JSON.stringify({ cle, t: entree.t, v: entree.v }));
        // Ménage : au-delà de FICHIERS_MAX, les plus anciennes partent.
        const noms = (await fsp.readdir(dossier())).filter(n => n.endsWith('.json'));
        if (noms.length > FICHIERS_MAX) {
            const datees = await Promise.all(noms.map(async n => {
                try { return { n, t: (await fsp.stat(path.join(dossier(), n))).mtimeMs }; } catch (e) { return { n, t: 0 }; }
            }));
            datees.sort((a, b) => a.t - b.t);
            await Promise.all(datees.slice(0, noms.length - FICHIERS_MAX)
                .map(d => fsp.unlink(path.join(dossier(), d.n)).catch(() => {})));
        }
    } catch (e) { /* disque plein, dossier en lecture seule : le cache est un confort */ }
}

const utile = (v) => !(v && Array.isArray(v.results) && v.results.length === 0);

/** Va chercher la liste à la source, une seule fois par clé à la fois. */
function rafraichir(cle, produire, garde) {
    if (enVol.has(cle)) return enVol.get(cle);
    const p = (async () => {
        try {
            const v = await produire();
            if (utile(v)) {
                const entree = { t: Date.now(), v };
                memoire.set(cle, entree, garde);
                await ecrireDisque(cle, entree);
            }
            return v;
        } finally { enVol.delete(cle); }
    })();
    enVol.set(cle, p);
    return p;
}

/**
 * @param {string} cle
 * @param {() => Promise<any>} produire
 * @returns {Promise<{valeur: any, etat: 'HIT'|'STALE'|'MISS', ageMs: number}>}
 */
async function servir(cle, produire, { frais = FRAIS_MS } = {}) {
    // Une liste valable un jour (les livres) reste bonne à montrer un mois : sans
    // cela, elle disparaissait à l'instant où elle devenait périmée (C8).
    const garde = Math.max(GARDE_MS, frais >= GARDE_MS ? 30 * frais : 0);
    let entree = memoire.get(cle);
    if (!entree) {
        entree = await lireDisque(cle, garde);
        if (entree) memoire.set(cle, entree, garde);
    }
    if (entree) {
        const ageMs = Date.now() - entree.t;
        if (ageMs < frais) return { valeur: entree.v, etat: 'HIT', ageMs };
        // Périmée : servie tout de suite ; la source est redemandée derrière,
        // et son échec éventuel ne concerne personne (health.track l'a noté).
        rafraichir(cle, produire, garde).catch(() => {});
        return { valeur: entree.v, etat: 'STALE', ageMs };
    }
    return { valeur: await rafraichir(cle, produire, garde), etat: 'MISS', ageMs: 0 };
}

/** Les réglages d'une source ont changé : ses listes gardées ne valent plus rien. */
async function oublier(sourceId) {
    const siennes = (cle) => String(cle).startsWith(sourceId + '|');
    for (const cle of [...memoire.map.keys()]) if (siennes(cle)) memoire.map.delete(cle);
    if (!disqueActif()) return;
    const noms = await fsp.readdir(dossier()).catch(() => []);
    await Promise.all(noms.filter((n) => n.endsWith('.json')).map(async (n) => {
        const f = path.join(dossier(), n);
        try { if (siennes(JSON.parse(await fsp.readFile(f, 'utf8')).cle)) await fsp.unlink(f); } catch (e) { /* illisible ou déjà partie */ }
    }));
}

/** Clé stable : la source, le genre de liste, et la requête triée sans ses paramètres volatils. */
function cleDe(sourceId, genre, query) {
    const q = Object.entries(query || {})
        .filter(([k]) => !['prio', '_', 't', 'source'].includes(k))
        .sort(([a], [b]) => a.localeCompare(b));
    return `${sourceId}|${genre}|${JSON.stringify(q)}`;
}

module.exports = { servir, cleDe, oublier, FRAIS_MS, GARDE_MS, _vider: () => { memoire.clear(); enVol.clear(); } };
