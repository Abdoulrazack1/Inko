// ============================================================
// lib/romans — les extensions de romans de LNReader (SRC-14)
// ------------------------------------------------------------
// LNReader (libre, MIT) est aux romans ce que Mihon est aux mangas : une app
// sans source à elle, et un dépôt d'extensions. Elles sont en JavaScript :
// le hub les fait tourner lui-même, sans moteur à installer.
//
// ── Ce qui est garanti ──────────────────────────────────────
//   · rien n'est demandé au dépôt avant que l'administrateur ajoute le
//     catalogue, et chaque extension s'installe par un clic ;
//   · chacune tourne dans son propre processus (lib/isolement) : ni disque, ni
//     programme, et les seuls sites que son code nomme, montrés sur sa carte ;
//   · le fichier installé garde son empreinte : modifié ensuite, il est refusé.
//
// ── Ce qui ne l'est pas ─────────────────────────────────────
// Ce dépôt ne signe pas ses fichiers : l'empreinte dit que le fichier n'a pas
// changé DEPUIS l'installation, pas qui l'a écrit. D'où l'isolement, et des
// mises à jour qui attendent toujours un clic.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');
const isolement = require('../isolement');
const regles = require('../du-site')('assets/js/romans-regles.js');   // les mêmes sur le téléphone sans PC (M46)

const BASE = process.env.INKO_ROMANS_DEPOT || regles.BASE;
const ADAPTATEUR = path.join(__dirname, 'adaptateur.js');
const MAX_INDEX = 4 * 1024 * 1024, MAX_CODE = 2 * 1024 * 1024, FRAIS = 60 * 60_000, REPOS = 5 * 60_000;
const METHODES = ['popular', 'latest', 'search', 'getManga', 'getChapters', 'getText'];

const erreur = (message, status = 400) => Object.assign(new Error(message), { status });
const sha256 = (t) => crypto.createHash('sha256').update(t).digest('hex');

// ── Ce qui est gardé ────────────────────────────────────────
const dossier = () => require('../dossiers').dossierDonnees('romans', 'INKO_ROMANS_DIR');
const fichierDe = (id) => path.join(dossier(), id, 'extension.js');
const reglage = () => path.join(require('../dossiers').dossierDonnees('reglages', 'INKO_REGLAGES_DIR'), 'romans.json');
/** @returns {{ catalogue: boolean, installees: Record<string, any> }} */
function lire() {
    try {
        const d = JSON.parse(fs.readFileSync(reglage(), 'utf8'));
        const bonnes = Object.entries(d.installees || {}).filter(([id, x]) => regles.ID.test(id) && x && x.sha256);
        return { catalogue: d.catalogue === true, installees: Object.fromEntries(bonnes) };
    } catch (e) { return { catalogue: false, installees: {} }; }
}
function ecrire(d) {
    const f = reglage();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + '.tmp', JSON.stringify(d, null, 2));
    fs.renameSync(f + '.tmp', f);
}

// ── Le catalogue ────────────────────────────────────────────
async function telecharger(url, max) {
    try {
        const r = await axios.get(url, { timeout: 20_000, maxContentLength: max, maxRedirects: 2, responseType: 'text', transformResponse: [(d) => d], headers: { 'User-Agent': 'Inko' } });
        return String(r.data);
    } catch (e) { throw erreur('Le catalogue de LNReader ne répond pas. Réessaie dans un instant.', 502); }
}
let garde = null;   // { le, vues }
async function catalogue(frais = false) {
    if (!frais && garde && Date.now() - garde.le < FRAIS) return garde.vues;
    const vues = regles.lireIndex(await telecharger(BASE + regles.INDEX, MAX_INDEX), BASE);
    garde = { le: Date.now(), vues };
    return vues;
}

const sitesDe = (site, code) => isolement.hotesValides(regles.sitesDe(site, code));

// ── Les sources ─────────────────────────────────────────────
function enSource(id, x) {
    const infos = { id, nom: x.nom, langue: x.langue, site: x.site, version: x.version };
    const src = isolement.charger(fichierDe(id), {
        hotes: x.hotes, adaptateur: ADAPTATEUR, infos, repos: REPOS,
        // Vérifiée à l'installation : inutile de lancer un processus par extension à chaque démarrage.
        description: { meta: { id, name: x.nom, version: x.version, lang: x.langue, baseUrl: x.site }, methodes: METHODES },
    });
    return Object.assign(src, {
        type: 'novel', unit: 'chapter', nsfw: false, contenu: 'mixte', cacheTtl: 300, filters: [], capabilities: ['popular', 'latest', 'search', 'manga', 'chapters', 'text'],
        description: 'Extension LNReader', imageHosts: x.hotes.filter((h) => !h.startsWith('*.')), romans: true,
    });
}
function sources() {
    return Object.entries(lire().installees).flatMap(([id, x]) => {
        try {
            if (sha256(fs.readFileSync(fichierDe(id), 'utf8')) !== x.sha256) throw new Error('fichier modifié depuis son installation');
            return [enSource(id, x)];
        } catch (e) { console.error(`[romans] ✖ ${id} refusée : ${e.message}`); return []; }
    });
}

// ── Installer, retirer ──────────────────────────────────────
async function installer(id) {
    const x = (await catalogue()).get(id);
    if (!x) throw erreur('Cette extension n’est plus dans le catalogue.', 404);
    const code = await telecharger(x.url, MAX_CODE);
    const hotes = sitesDe(x.site, code);
    const cible = fichierDe(id), essai = path.join(dossier(), `${id}.essai`);
    fs.rmSync(essai, { recursive: true, force: true });
    fs.mkdirSync(essai, { recursive: true });
    try {
        // Essayée à part : une extension illisible ne remplace pas celle qui marche.
        fs.writeFileSync(path.join(essai, 'extension.js'), code);
        isolement.charger(path.join(essai, 'extension.js'), { hotes, adaptateur: ADAPTATEUR, infos: { id, nom: x.nom, langue: x.langue, site: x.site, version: x.version } });
        fs.mkdirSync(path.dirname(cible), { recursive: true });
        fs.renameSync(path.join(essai, 'extension.js'), cible);
    } catch (e) { throw erreur(`« ${x.nom} » ne se charge pas : ${e.message}`, 502); } finally { fs.rmSync(essai, { recursive: true, force: true }); }
    const d = lire();
    const neuve = { nom: x.nom, site: x.site, langue: x.langue, version: x.version, hotes, sha256: sha256(code), le: new Date().toISOString() };
    ecrire({ ...d, installees: Object.fromEntries([...Object.entries(d.installees).filter(([k]) => k !== id), [id, neuve]]) });
}
function retirer(id) {
    const d = lire();
    const restent = Object.entries(d.installees).filter(([k]) => k !== id);
    if (restent.length === Object.keys(d.installees).length) throw erreur('Cette extension n’est pas installée.', 404);
    ecrire({ ...d, installees: Object.fromEntries(restent) });
    fs.rmSync(path.dirname(fichierDe(id)), { recursive: true, force: true });
}

/** Ce que l'écran montre. Sans catalogue, les extensions installées restent gérables. */
async function publier(frais) {
    const d = lire();
    let vues = new Map(), panne = '';
    if (d.catalogue) {
        try { vues = await catalogue(frais); }
        catch (e) { if (!Object.keys(d.installees).length) throw e; panne = e.message; }   // ses extensions se retirent quand même
    }
    return { catalogue: d.catalogue, panne, extensions: regles.liste(vues, d.installees) };
}

// ── Routes (administrateur) ─────────────────────────────────
const servir = (f) => async (req, res, next) => {
    try { res.json(await f(req)); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); next(e); }
};
const resume = servir(() => { const d = lire(); return { catalogue: d.catalogue, installees: Object.keys(d.installees).length }; });
const lister = servir((req) => publier(req.query.frais === '1'));
const reglerCatalogue = servir(async (req) => {
    const voulu = req.body.actif === true;
    if (voulu) await catalogue(true);   // un catalogue muet n'est pas ajouté
    ecrire({ ...lire(), catalogue: voulu });
    return publier(false);
});
/** @type {Promise<any>} */
let file = Promise.resolve();   // une installation à la fois : elles réécrivent le même réglage
const agir = servir((req) => {
    const id = String(req.body.id || ''), action = String(req.body.action || '');
    const tour = file.then(async () => {
        if (action === 'retirer') retirer(id);
        else if (action === 'installer' || action === 'majour') { if (!lire().catalogue) throw erreur('Ajoute d’abord le catalogue.', 409); await installer(id); }
        else throw erreur('Action inconnue.');
        require('../../extensions/loader').reload();
        return { ok: true };
    });
    file = tour.catch(() => {});
    return tour;
});

module.exports = { sources, resume, lister, reglerCatalogue, agir, _internes: { sitesDe, oublierCatalogue: () => { garde = null; } } };
