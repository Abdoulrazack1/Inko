// @ts-check
// ============================================================
// loader.js — Charge dynamiquement les extensions
// ============================================================
// Au boot, scanne `server/extensions/` et charge tous les sous-dossiers
// qui exportent une source valide. Expose un registre interrogeable.
// ============================================================
const fs   = require('fs');
const os   = require('os');
const path = require('path');
const { validateSource } = require('../lib/source-interface');
const SourcesLivrees = require('../lib/sources-livrees');

const EXT_DIR = __dirname;
/** @typedef {import('../../extensions-community/extension').Source} Source */
/** @type {Map<string, Source>} */
const registry = new Map(); // id → source

// Liste des extensions DÉSINSTALLÉES par l'utilisateur (issue #2). Stockée dans
// un dossier inscriptible qui SURVIT aux mises à jour de l'app (les extensions
// sont bundlées : les supprimer physiquement ne tiendrait pas). Le loader
// ignore simplement ces ids au chargement.
function uninstalledPath() {
    const base = process.env.APPDATA || path.join(os.homedir(), '.config');
    return path.join(base, 'Inko', 'uninstalled-extensions.json');
}
function readUninstalled() {
    try { return new Set(JSON.parse(fs.readFileSync(uninstalledPath(), 'utf8'))); }
    catch (e) { return new Set(); }
}
function writeUninstalled(set) {
    try {
        fs.mkdirSync(path.dirname(uninstalledPath()), { recursive: true });
        fs.writeFileSync(uninstalledPath(), JSON.stringify([...set]));
    } catch (e) {}
}

// Canal officiel (vérifié par SHA-256 à l'installation/MAJ) — audit S13
const OFFICIAL_IDS = new Set([
    'mangadex', 'weebcentral', 'sushiscan', 'novelfull', 'novelbin',
    'royalroad', 'chireads', 'gutenberg', 'gutenberg-fr', 'wikisource',
    'wikisource-en', 'gallica', 'internet-archive',
]);

// ── Audit SEC-08 : vérification d'empreinte AU CHARGEMENT ────
// Le commentaire ci-dessus affirmait que le canal officiel était vérifié par
// SHA-256. C'était vrai à l'INSTALLATION, pas au chargement : un index.js
// modifié après coup — autre processus, sauvegarde restaurée, édition
// manuelle, malware — était exécuté sans broncher à chaque démarrage, avec
// les pleins droits Node.
// On compare donc chaque extension officielle à hashes.json au boot.
// Politique : on REFUSE de charger une extension officielle altérée. Une
// extension non officielle reste chargée (elle n'a pas d'empreinte de
// référence) mais l'avertissement existant s'applique déjà.
// EXT_ALLOW_MODIFIED=1 permet de développer sur une extension officielle
// sans se faire refuser à chaque sauvegarde.
const crypto = require('crypto');
const ALLOW_MODIFIED = process.env.EXT_ALLOW_MODIFIED === '1';

let _expectedHashes = null;
function expectedHashes() {
    if (_expectedHashes) return _expectedHashes;
    // hashes.json vit avec les sources de référence, pas avec la copie runtime.
    const candidates = [
        path.join(__dirname, '..', '..', 'extensions-community', 'hashes.json'),
        path.join(__dirname, 'hashes.json'),
    ];
    for (const p of candidates) {
        try {
            _expectedHashes = JSON.parse(fs.readFileSync(p, 'utf8'));
            return _expectedHashes;
        } catch (e) { /* fichier absent : on essaie le suivant */ }
    }
    _expectedHashes = {};
    return _expectedHashes;
}

// Renvoie null si l'extension est intègre (ou non vérifiable), sinon la raison.
function integrityProblem(id, file) {
    // SRC-02 : une extension venue d'un dépôt tiers garde l'empreinte installée.
    if (!OFFICIAL_IDS.has(id)) return require('../lib/depots-extensions').integrite(id, file);
    const want = expectedHashes()[id];
    if (!want) return null;                          // empreinte inconnue : rien à comparer
    let got;
    try { got = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
    catch (e) { return `illisible (${e.code || e.message})`; }
    if (got === want || SourcesLivrees.reconnue(id, got)) return null;
    return `empreinte SHA-256 différente de la référence (attendu ${want.slice(0, 12)}…, obtenu ${got.slice(0, 12)}…)`;
}

// ── Installation des sources de reference (defaut d'installation) ──
// `server/extensions/` est gitignore : c'est la copie RUNTIME. Mais RIEN ne
// la remplissait — ni le Dockerfile, ni le build desktop, ni un script
// d'installation. Consequence : tout clone frais, toute image Docker et
// toute CI demarraient avec ZERO source, donc un catalogue vide, sans que
// rien ne l'explique. Ca ne se voyait pas en developpement parce que le
// dossier existait deja sur les machines qui avaient servi a le creer.
//
// On installe donc les sources de reference quand elles manquent. Celles
// deja presentes relevent de lib/sources-livrees.js ; EXT_ALLOW_MODIFIED=1
// laisse a un contributeur sa version modifiee.
const COMMUNITY_DIR = path.join(__dirname, '..', '..', 'extensions-community');
function installerSourcesManquantes() {
    let refs;
    try { refs = fs.readdirSync(COMMUNITY_DIR, { withFileTypes: true }); }
    catch (e) { return 0; }   // pas de dossier de reference (image minimale) : on n'invente rien
    let posees = 0;
    for (const d of refs) {
        if (!d.isDirectory()) continue;
        const src = path.join(COMMUNITY_DIR, d.name, 'index.js');
        const dst = path.join(EXT_DIR, d.name, 'index.js');
        if (!fs.existsSync(src) || fs.existsSync(dst)) continue;
        try {
            fs.mkdirSync(path.dirname(dst), { recursive: true });
            // copyFileSync, pas de reecriture : l'empreinte SHA-256 doit
            // rester identique a la reference, sinon le controle d'integrite
            // refuserait l'extension qu'on vient d'installer.
            fs.copyFileSync(src, dst);
            posees++;
        } catch (e) { console.warn(`[ext] installation de "${d.name}" impossible : ${e.message}`); }
    }
    if (posees) console.log(`[ext] ${posees} source(s) de reference installee(s) depuis extensions-community/`);
    return posees;
}

function loadAll() {
    if (registry.size) return registry; // déjà chargé

    installerSourcesManquantes();
    // Après une mise à jour d'Inko, l'ancienne copie d'une source était refusée.
    if (!ALLOW_MODIFIED) SourcesLivrees.rafraichir(COMMUNITY_DIR, EXT_DIR);

    const uninstalled = readUninstalled();
    let entries;
    try { entries = fs.readdirSync(EXT_DIR, { withFileTypes: true }); }
    catch (e) { console.warn('[ext] impossible de lire le dossier extensions:', e.message); return registry; }

    entries
        .filter(d => d.isDirectory())
        .forEach(d => {
            const indexPath = path.join(EXT_DIR, d.name, 'index.js');
            if (!fs.existsSync(indexPath)) return;
            if (uninstalled.has(d.name)) return;   // désinstallée par l'utilisateur

            // Audit SEC-08 : contrôle d'intégrité AVANT le require — une fois
            // le module chargé, son code s'est déjà exécuté.
            const problem = integrityProblem(d.name, indexPath);
            if (problem) {
                if (ALLOW_MODIFIED) {
                    console.warn(`[ext] ⚠ "${d.name}" modifiée (${problem}) — chargée quand même (EXT_ALLOW_MODIFIED=1)`);
                } else {
                    console.error(`[ext] ✖ "${d.name}" REFUSÉE : ${problem}`);
                    console.error('       Cette extension officielle a été modifiée depuis sa publication.');
                    console.error('       Réinstalle-la depuis Sources, ou EXT_ALLOW_MODIFIED=1 si c\'est voulu (développement).');
                    return;
                }
            }

            try {
                // Force le re-require (utile en dev)
                // SRC-01 : une extension venue d'un dépôt tiers tourne dans son
                // propre processus, avec les seuls sites déclarés ; elle n'a
                // plus les droits du serveur.
                const venueDepot = OFFICIAL_IDS.has(d.name) ? null : require('../lib/depots-extensions').origine(d.name);
                let src;
                if (venueDepot) {
                    src = require('../lib/isolement').charger(indexPath, { hotes: venueDepot.hotes || [] });
                } else {
                    delete require.cache[require.resolve(indexPath)];
                    src = require(indexPath);
                }
                const v = validateSource(src);
                if (!v.ok) {
                    console.warn(`[ext] "${d.name}" rejeté: ${v.errors.join(', ')}`);
                    return;
                }
                if (uninstalled.has(src.id)) return;   // désinstallée (par id)
                registry.set(src.id, src);
                // SRC-04 : l'extension reçoit ses réglages avant tout appel.
                require('../lib/reglages-sources').appliquer(src);
                console.log(`[ext] ✓ ${src.id} v${src.version} (${src.name})`);
                // Audit S13 : une extension = du JS exécuté avec les pleins
                // pouvoirs Node dans ce process. Le canal officiel est vérifié
                // par SHA-256 ; tout id hors canal est signalé clairement pour
                // que l'admin sache qu'il fait confiance à du code tiers.
                const venue = OFFICIAL_IDS.has(src.id) ? null : require('../lib/depots-extensions').origine(src.id);
                if (venue) console.log(`[ext]   « ${src.id} » vient du dépôt ${venue.depot} (empreinte et signature vérifiées à l'installation), isolée : ${(src.hotesDeclares || []).join(', ') || 'aucun site'}`);
                else if (!OFFICIAL_IDS.has(src.id)) {
                    console.warn(`[ext] ⚠ "${src.id}" n'est pas une extension officielle : code tiers non vérifié, exécuté avec les droits du serveur (audit S13)`);
                }
            } catch (e) {
                console.warn(`[ext] "${d.name}" échec de chargement:`, e.message);
            }
        });

    // SRC-12 : les serveurs de la maison (Komga, Kavita, Suwayomi, OPDS).
    for (const s of require('../lib/mes-serveurs').sources()) {
        registry.set(s.id, s);
        require('../lib/reglages-sources').appliquer(s);
    }
    // SRC-14 : les extensions de romans de LNReader, isolées elles aussi.
    for (const s of require('../lib/romans').sources()) registry.set(s.id, s);

    return registry;
}

function getAll() {
    return [...loadAll().values()];
}

/** @param {string} id @returns {Source|null} */
function get(id) {
    return loadAll().get(id) || null;
}

/**
 * Manifest publique (sans les fonctions, juste les métadonnées).
 */
function adresseDe(id) {
    try { return require('../lib/reseau-sortant').adresseDe(id); } catch (e) { return null; }
}

function depotDe(id) {
    try { return require('../lib/depots-extensions').depotDe(id); } catch (e) { return null; }
}

// SRC-03 : une extension peut déclarer `contenu`. Sinon : `nsfw` vaut
// « adulte », et les sources officielles connues pour tenir des titres pour
// adultes à part (servis seulement dans l'espace +18) sont « mixtes ».
const CONTENU_OFFICIEL = { mangadex: 'mixte', sushiscan: 'mixte' };
function contenuDe(s) {
    const declare = /** @type {any} */ (s).contenu;
    if (['sur', 'mixte', 'adulte'].includes(declare)) return declare;
    if (s.nsfw) return 'adulte';
    return (OFFICIAL_IDS.has(s.id) && CONTENU_OFFICIEL[s.id]) || 'sur';
}

function manifest() {
    return getAll().map(s => ({
        id:           s.id,
        name:         s.name,
        lang:         s.lang,
        baseUrl:      s.baseUrl,
        // SRC-05 : la nouvelle adresse du site, quand il a déménagé et que
        // l'administrateur l'a indiquée. null sinon.
        adresse:      adresseDe(s.id),
        // SRC-02 : le dépôt tiers d'où vient l'extension ; null pour une officielle.
        depot:        OFFICIAL_IDS.has(s.id) ? null : depotDe(s.id),
        // SRC-01 : tourne dans son propre processus, avec ces seuls sites.
        // SRC-12 : vient d'un serveur de la maison, { id, type, nom }. null sinon.
        serveur:      (/** @type {any} */ (s)).serveur || null,
        // SRC-14 : extension LNReader ; elle se gère depuis sa propre feuille.
        ...((/** @type {any} */ (s)).romans ? { romans: true } : {}),
        isolee:       !!(/** @type {any} */ (s)).isolee,
        hotes:        (/** @type {any} */ (s)).isolee ? ((/** @type {any} */ (s)).hotesDeclares || []) : null,
        nsfw:         !!s.nsfw,
        // SRC-03 : ce que la source montre — 'sur', 'mixte' (des titres pour
        // adultes, à part dans l'espace +18) ou 'adulte'.
        contenu:      contenuDe(s),
        version:      s.version,
        type:         s.type || 'manga',   // 'manga' (images) | 'novel' (texte)
        // unit : découpe l'affichage « Chapitre » vs « Tome » (audit §6). L'axe
        // correct n'est PAS manga/roman mais sérialisé-par-épisodes vs publié-par-
        // volumes : une source ne bascule en 'volume' que si elle le déclare.
        unit:         s.unit === 'volume' ? 'volume' : 'chapter',
        description:  s.description || '',
        capabilities: s.capabilities || [],
        // Audit BUG-06 : tris réellement honorés. Absent = la source ne se
        // prononce pas, l'UI garde tous ses tris (rétro-compatible).
        sorts:        Array.isArray(s.sorts) ? s.sorts : null,
        // Filtres reellement honores par la source. Meme contrat que `sorts` :
        // absent = la source ne se prononce pas, l'interface garde tout
        // (retro-compatible). Declare = elle ne montre que ce qui agit.
        filters:      Array.isArray(s.filters) ? s.filters : null,
        // Titre, auteur, ISBN, catégorie : ce que la source cherche elle-même.
        searchBy:     Array.isArray(s.searchBy) ? s.searchBy : [],
        subjectLang:  s.subjectLang || null,
        // Audit PERF-08 : hôtes servant les IMAGES de cette source, quand ils
        // diffèrent du site lui-même (CDN de scans). Ils élargissent la liste
        // blanche du proxy d'images — et rien d'autre.
        imageHosts:   Array.isArray(s.imageHosts) ? s.imageHosts : [],
        // Audit AMEL-64 : duree de cache propre a la source (secondes). Une
        // fiche du domaine public ne changera jamais ; un scan suivi peut
        // sortir un chapitre dans l'heure. Absent = defaut global.
        cacheTtl:     Number.isFinite(Number(s.cacheTtl)) ? Number(s.cacheTtl) : null,
    }));
}

/**
 * Renvoie la source par défaut (la première chargée). En modèle Mihon strict,
 * il n'y a pas de "défaut" et le client doit toujours préciser ?source=...
 * On garde une fallback pour ne pas casser les routes existantes.
 */
function defaultSource() {
    const all = getAll();
    // WeebCentral héberge les pages des titres populaires (MangaDex en licencie
    // beaucoup en "externalUrl" → illisibles). On le privilégie par défaut.
    const preferred = ['weebcentral', 'sushiscan'];
    for (const id of preferred) {
        const s = all.find(x => x.id === id);
        if (s) return s;
    }
    return all[0] || null;
}

// Recharge le registre (après installation/MAJ d'une extension)
function reload() {
    // SRC-01 : les processus des extensions isolées s'arrêtent avec elles.
    for (const s of registry.values()) {
        const src = /** @type {any} */ (s);
        if (src && typeof src._arreter === 'function') src._arreter();
    }
    registry.clear();
    return loadAll();
}

// Désinstalle / réinstalle une extension (issue #2) — persistant, puis reload.
function uninstall(id) {
    const set = readUninstalled(); set.add(id); writeUninstalled(set); reload();
    return [...set];
}
function reinstall(id) {
    const set = readUninstalled(); set.delete(id); writeUninstalled(set); reload();
    return [...set];
}
function isUninstalled(id) { return readUninstalled().has(id); }
function uninstalledList() { return [...readUninstalled()]; }

const estOfficielle = (id) => OFFICIAL_IDS.has(id);

module.exports = { estOfficielle, contenuDe, loadAll, getAll, get, manifest, defaultSource, reload, uninstall, reinstall, isUninstalled, uninstalledList };
