// ============================================================
// extensions.controller.js — Mises à jour des extensions Inko
// ------------------------------------------------------------
// Source de vérité des dernières versions : extensions-community/
// (versions.json + <id>/index.js). En dev, on lit le dossier local ;
// en prod/desktop (où ce dossier n'est pas packagé), on récupère
// depuis le dépôt GitHub officiel (raw), épinglé — pas d'URL arbitraire.
// ============================================================
const fs     = require('fs');
const path   = require('path');
const crypto = require('crypto');
const axios  = require('axios');
const extensions = require('../extensions/loader');
const health     = require('../lib/source-health');
const signature  = require('../lib/signature-extensions');
const Depots     = require('../lib/depots-extensions');   // SRC-02

// Audit S-2 : on ne tire plus depuis la branche mutable `main` (un commit
// poussé par erreur ou un compte compromis se propageait instantanément à
// toutes les instances). On récupère depuis un TAG DE RELEASE immuable —
// la dernière release publiée, résolue via l'API GitHub — avec un repli figé.
const REPO           = 'Abdoulrazack1/Inko';
const DEFAULT_EXT_REF = 'v2.3.2';    // repli si l'API GitHub est injoignable (bumpé par release)
const rawUrl = (ref, p) => `https://raw.githubusercontent.com/${REPO}/${ref}/${p}`;
const COMMUNITY_DIR  = path.join(__dirname, '..', '..', 'extensions-community');
const RUNTIME_DIR    = path.join(__dirname, '..', 'extensions');

let _refCache = null;   // { ref, at }
async function resolveRef() {
    if (process.env.EXT_UPDATE_REF) return process.env.EXT_UPDATE_REF;   // épinglage manuel
    if (_refCache && Date.now() - _refCache.at < 3600_000) return _refCache.ref;
    let ref = DEFAULT_EXT_REF;
    try {
        const r = await axios.get(`https://api.github.com/repos/${REPO}/releases/latest`,
            { timeout: 10000, headers: { 'User-Agent': 'Inko' } });
        if (r.data && r.data.tag_name) ref = r.data.tag_name;   // tag immuable
    } catch (e) { /* API injoignable : on garde le repli figé */ }
    _refCache = { ref, at: Date.now() };
    return ref;
}
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// Un id d'extension ne peut être qu'un slug simple : empêche le path-traversal
// (ex. "../../server" écrirait du code hors du dossier extensions = RCE).
const VALID_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

// Compare deux versions "x.y.z[-tag]" : >0 si a plus récente que b
function cmpVer(a, b) {
    const pa = String(a || '0').split(/[.\-]/);
    const pb = String(b || '0').split(/[.\-]/);
    const n = Math.max(pa.length, pb.length);
    for (let i = 0; i < n; i++) {
        const na = parseInt(pa[i], 10) || 0;
        const nb = parseInt(pb[i], 10) || 0;
        if (na !== nb) return na - nb;
    }
    return 0;
}

// ── DSK-08 : d'où viennent les dernières versions ──────────
// L'application installée EMBARQUE extensions-community/ (pour installer ses
// sources au premier démarrage). Lu en premier, ce dossier faisait comparer
// la version installée… à la copie livrée avec elle : « tout est à jour »,
// toujours, et aucun correctif de source n'arrivait entre deux versions de
// l'application (la réparation de SushiScan en aurait exigé une).
// Installée, l'application interroge donc d'abord la dernière version publiée,
// et ne retombe sur sa copie que hors ligne. Depuis les sources, le dossier
// local reste la référence (c'est là qu'on développe les extensions).
const distantDAbord = () => !!process.env.APP_VERSION || process.env.EXT_SOURCE === 'distant';

async function lireCommunaute(chemin, enTexte = false) {
    const local = async () => {
        const p = path.join(COMMUNITY_DIR, ...chemin.split('/'));
        const t = fs.readFileSync(p, 'utf8');
        return enTexte ? t : JSON.parse(t);
    };
    const distant = async () => {
        const ref = await resolveRef();
        const r = await axios.get(rawUrl(ref, 'extensions-community/' + chemin.split('/').map(encodeURIComponent).join('/')),
            { timeout: enTexte ? 20000 : 10000, responseType: 'text', transformResponse: [(d) => d] });
        const t = typeof r.data === 'string' ? r.data : String(r.data);
        return enTexte ? t : JSON.parse(t);
    };
    const ordre = distantDAbord() ? [distant, local] : [local, distant];
    let derniere;
    for (const essai of ordre) {
        try { return await essai(); } catch (e) { derniere = e; }
    }
    throw derniere;
}

async function getLatestManifest() {
    try { return await lireCommunaute('versions.json'); } catch (e) { return {}; }
}

// Empreintes SHA-256 attendues (audit S-2), depuis le même tag que les sources.
// EXT-15 : quand l'application livre une clé publique, les empreintes ne
// valent que signées. Le texte EXACT est vérifié (pas un JSON réécrit : un
// espace de différence change la signature). La signature est lue au même
// endroit que les empreintes — sinon un mélange local/distant passerait pour
// une attaque.
async function getExpectedHashes() {
    let texte;
    try { texte = await lireCommunaute('hashes.json', true); } catch (e) { return {}; }
    if (signature.active()) {
        let sig = null;
        try { sig = await lireCommunaute('hashes.json.sig', true); } catch (e) { /* absente */ }
        if (!signature.verifier(texte, sig)) {
            console.error('[ext] ✖ hashes.json : signature absente ou invalide — empreintes ignorées, aucune installation');
            return {};
        }
    }
    try { return JSON.parse(texte); } catch (e) { return {}; }
}

// Notes de version (changelog.json), depuis le même endroit que les empreintes.
async function getChangelog() {
    try { return await lireCommunaute('changelog.json'); } catch (e) { return {}; }
}
/** Les notes des versions entre l'installée (exclue) et la dernière (incluse), la plus récente d'abord. */
function notesEntre(entrees, actuelle, derniere) {
    return (entrees || [])
        .filter(e => e && e.version && (!actuelle || cmpVer(e.version, actuelle) > 0) && cmpVer(e.version, derniere) <= 0)
        .sort((a, b) => cmpVer(b.version, a.version))
        .map(e => ({ version: e.version, date: e.date || null, notes: Array.isArray(e.notes) ? e.notes.map(String) : [] }));
}

// Audit SEC-07 : la vérification était annoncée « fail-closed » mais ne l'était
// qu'à moitié. getExpectedHashes() renvoie {} quand le réseau échoue, et la
// vérification ne se déclenchait que `if (expectedHash)` — donc un hash absent
// ou injoignable faisait installer du JS EXÉCUTÉ PAR LE SERVEUR sans aucun
// contrôle. Désormais : pas de hash attendu = refus, sauf opt-in explicite.
const ALLOW_UNVERIFIED = process.env.ALLOW_UNVERIFIED_EXTENSIONS === '1';

// Récupère la source d'une extension et VÉRIFIE son empreinte.
async function getLatestSource(id, expectedHash) {
    // Même ordre que le manifeste et les empreintes : une source prise ailleurs
    // que son empreinte serait refusée, ce qui est le comportement voulu.
    const src = await lireCommunaute(id + '/index.js', true);
    if (!expectedHash) {
        if (!ALLOW_UNVERIFIED) {
            throw new Error(
                'aucune empreinte SHA-256 connue pour cette extension — installation refusée. ' +
                'Vérifie que extensions-community/hashes.json est accessible, ' +
                'ou définis ALLOW_UNVERIFIED_EXTENSIONS=1 pour passer outre en connaissance de cause.');
        }
        console.warn(`[ext] ⚠ "${id}" installée SANS vérification d'empreinte (ALLOW_UNVERIFIED_EXTENSIONS=1)`);
        return src;
    }
    const got = sha256(Buffer.from(src, 'utf8'));
    if (got !== expectedHash) throw new Error('empreinte SHA-256 invalide (source rejetée)');
    return src;
}

// GET /api/extensions/:id/versions — SRC-03 : le journal des versions d'une
// extension officielle, la plus récente d'abord (changelog.json du dépôt).
async function journalVersions(req, res, next) {
    try {
        const id = String(req.params.id || '');
        if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) return res.status(400).json({ error: 'Extension inconnue' });
        const changelog = await getChangelog();
        res.json({ id, versions: notesEntre(changelog[id], null, '999999.0.0') });
    } catch (e) { next(e); }
}

// GET /api/extensions/updates — état des MAJ disponibles
async function checkUpdates(_req, res, next) {
    try {
        const [latest, hashes, changelog] = await Promise.all([getLatestManifest(), getExpectedHashes(), getChangelog()]);
        const installed = extensions.manifest();
        const installedIds = new Set(installed.map(s => s.id));
        // Avant d'installer : ce qui change (notes) et ce qui sera vérifié
        // (l'empreinte attendue). Sans empreinte, l'installation sera refusée
        // (SEC-07) : on le dit ici plutôt qu'après le clic.
        const details = (id, actuelle, derniere) => ({
            notes: notesEntre(changelog[id], actuelle, derniere),
            empreinte: hashes[id] || null,
        });
        const list = installed.map(s => {
            const hasUpdate = latest[s.id] ? cmpVer(latest[s.id], s.version) > 0 : false;
            return {
                id: s.id, name: s.name, type: s.type || 'manga',
                current: s.version, latest: latest[s.id] || s.version, hasUpdate,
                ...(hasUpdate ? details(s.id, s.version, latest[s.id]) : {}),
            };
        });
        // Nouvelles sources publiées mais pas encore installées
        const available = Object.keys(latest)
            .filter(id => !installedIds.has(id))
            .map(id => ({ id, latest: latest[id], isNew: true, ...details(id, null, latest[id]) }));
        // SRC-02 : les dépôts tiers, chacun pour ses propres extensions.
        const tiers = await Depots.etat(installed, cmpVer).catch(() => ({ misesAJour: [], nouvelles: [], erreurs: [] }));
        for (const m of tiers.misesAJour) {
            const i = list.findIndex(x => x.id === m.id);
            if (i >= 0) list[i] = { ...list[i], latest: m.latest, hasUpdate: true, depot: m.depot, notes: [], empreinte: 'signée par le dépôt' };
        }
        available.push(...tiers.nouvelles.map(n => ({ ...n, isNew: true, notes: [], empreinte: 'signée par le dépôt' })));
        const count = list.filter(x => x.hasUpdate).length + available.length;
        res.json({ installed: list, available, count, depotsEnErreur: tiers.erreurs, source: fs.existsSync(path.join(COMMUNITY_DIR, 'versions.json')) ? 'local' : 'github' });
    } catch (e) { next(e); }
}

// POST /api/extensions/update { ids?: [] } — installe les MAJ (et nouvelles sources)
async function applyUpdates(req, res, next) {
    try {
        const reqIds = Array.isArray(req.body && req.body.ids) ? req.body.ids : null;
        const latest = await getLatestManifest();
        const hashes = await getExpectedHashes();
        const installed = extensions.manifest();
        const byId = Object.fromEntries(installed.map(s => [s.id, s]));
        // Cibles : celles demandées, sinon toutes celles avec MAJ ou nouvelles
        const candidates = reqIds || Object.keys(latest);
        const targets = candidates.filter(id => {
            const cur = byId[id];
            return !cur || (latest[id] && cmpVer(latest[id], cur.version) > 0);
        });
        // SRC-02 : « tout mettre à jour » inclut les mises à jour des dépôts
        // tiers ; une NOUVELLE extension tierce ne s'installe qu'à la demande.
        let tiers = [];
        if (!reqIds) {
            try { tiers = (await Depots.etat(installed, cmpVer)).misesAJour.map(m => m.id); } catch (e) { tiers = []; }
        } else {
            tiers = reqIds.filter(id => !latest[id] && !extensions.estOfficielle(id));
        }
        const updated = [], failed = [], verifiees = new Map();   // clés venues de la requête : une Map, pas un objet
        for (const id of tiers) {
            try {
                const r = await Depots.installer(id);
                if (!r) { failed.push({ id, error: 'aucun dépôt ne publie cette extension' }); continue; }
                updated.push(id);
                verifiees.set(id, r.sha256);
            } catch (e) { failed.push({ id, error: e.expose || e.code ? e.message : require('../lib/message-public').messagePublic(e, 'ext-maj').message }); }
        }
        for (const id of targets.filter(x => !tiers.includes(x))) {
            try {
                if (!VALID_ID.test(id)) throw new Error('identifiant invalide');
                const src = await getLatestSource(id, hashes[id]);   // vérifie le SHA-256 si connu
                if (!src || !/module\.exports/.test(src)) throw new Error('source invalide');
                const dir = path.join(RUNTIME_DIR, id);
                fs.mkdirSync(dir, { recursive: true });
                fs.writeFileSync(path.join(dir, 'index.js'), src);
                updated.push(id);
                verifiees.set(id, hashes[id] || null);   // l'empreinte contrôlée par getLatestSource
            } catch (e) { failed.push({ id, error: require('../lib/message-public').messagePublic(e, 'ext-maj').message }); }   // SEC-05
        }
        extensions.reload();
        res.json({ ok: true, updated, failed, verifiees: Object.fromEntries(verifiees) });
    } catch (e) { next(e); }
}

// POST /api/extensions/:id/bac-a-sable — essayer une source sur UNE série
//
// « Tester » ne répond qu'à « la source répond-elle ? ». Une source peut
// très bien répondre à une recherche et ne jamais rendre de chapitres,
// ou rendre des chapitres sans pages lisibles — et on le découvrait en
// l'activant. Le bac à sable déroule la chaîne complète sur une seule
// œuvre et rend CHAQUE étape, parce qu'une source casse presque toujours
// à une étape précise.
//
// Rien n'est activé, installé, ni écrit. La requête est bornée à 200
// caractères : ce champ part vers un site tiers.
async function bacASable(req, res, next) {
    try {
        const src = extensions.get(req.params.id);
        if (!src) return res.status(404).json({ ok: false, error: 'Source inconnue' });
        const q = String((req.body && req.body.requete) || '').slice(0, 200);
        try {
            const r = await require('../lib/bac-a-sable').essayer(src, q);
            res.json({ ok: true, source: src.id, ...r });
        } catch (e) {
            // Même choix que `testSource` : un échec attendu est un 200
            // avec le message brut, pas une 5xx. Le front l'affiche tel quel.
            res.json({ ok: false, error: require('../lib/message-public').messagePublic(e, 'ext').message });   // SEC-05
        }
    } catch (e) { next(e); }
}

// GET /api/extensions/:id/test — test de connectivité léger (audit §7.3 rec 2)
async function testSource(req, res, next) {
    try {
        const src = extensions.get(req.params.id);
        if (!src) return res.status(404).json({ ok: false, error: 'Source inconnue' });
        try {
            const r = await health.test(src);
            res.json({ ok: true, method: r.method, count: r.count, ms: r.ms });
        } catch (e) {
            // Échec attendu (source cassée) : 200 avec ok:false + message brut,
            // pas une 5xx — le front affiche l'erreur telle quelle.
            res.json({ ok: false, error: require('../lib/message-public').messagePublic(e, 'ext').message });   // SEC-05
        }
    } catch (e) { next(e); }
}

// GET /api/extensions/health — instantané santé
//
// Audit AMEL-65 : cet endpoint était réservé à l'admin alors que la donnée
// qu'il porte répond à une question d'UTILISATEUR — « pourquoi cette source ne
// renvoie rien ? ». En mode local il n'y a d'ailleurs qu'un compte, donc la
// restriction ne protégeait personne tout en privant tout le monde. Rien ici
// n'est confidentiel : ce sont des compteurs de disponibilité de sites publics.
async function healthStatus(_req, res, next) {
    try {
        const byId = Object.fromEntries(extensions.manifest().map(s => [s.id, s]));
        const couverture = require('../lib/couverture-champs');
        // « Pourquoi cette source n'affiche pas de date ? » se repondait
        // jusqu'ici en lisant le code de l'extension. Le rapport dit ce qui
        // n'a JAMAIS ete fourni, et sur combien d'elements — de quoi
        // distinguer un site avare d'une lecture oubliee.
        const rows = health.snapshot().map(h => ({
            ...h, name: byId[h.id]?.name || h.id, champs: couverture.rapport(h.id),
        }));
        // Inclut aussi les sources jamais appelées (aucune donnée de santé encore)
        for (const s of extensions.manifest()) {
            if (!rows.find(r => r.id === s.id))
                rows.push({ id: s.id, name: s.name, okAt: null, failAt: null, error: null, oks: 0, fails: 0, streak: 0, videAt: null, vides: 0 });
        }
        // SRC-06 : sept jours de disponibilité, et la dernière panne en clair.
        const hist = await require('../lib/sante-historique').lire(7);
        for (const r of rows) r.historique = hist[r.id] || null;
        res.json(rows);
    } catch (e) { next(e); }
}

// GET /api/instance — sante de l'instance (audit AMEL-116)
//
// /api/health repond par oui/non : il sert de sonde Docker, pas de tableau de
// bord. Quand quelque chose ne va pas, il ne dit ni depuis quand, ni si les
// sauvegardes tournent, ni s'il reste de la place — donc rien de ce qu'on a
// besoin de savoir AVANT que ca casse.
async function instanceStatus(_req, res, next) {
    try {
        const os = require('os');
        const fsp = require('fs');
        const { pool } = require('../config/db');
        const bk = require('../lib/backup');

        let base = { ok: false, error: null, latenceMs: null };
        const t0 = Date.now();
        try {
            await pool.query('SELECT 1');
            base = { ok: true, error: null, latenceMs: Date.now() - t0 };
        } catch (e) { base = { ok: false, error: String(e.message || e).slice(0, 160), latenceMs: null }; }

        // Comptages : ce sont eux qui disent si l'instance SERT a quelque chose.
        // Une base « up » sans aucune donnee est un symptome, pas une sante.
        let volumes = null;
        if (base.ok) {
            try {
                const [[c]] = await pool.query(`SELECT
                    (SELECT COUNT(*) FROM users) AS comptes,
                    (SELECT COUNT(*) FROM favorites) AS favoris,
                    (SELECT COUNT(*) FROM read_chapters) AS chapitresLus,
                    (SELECT COUNT(*) FROM notifications) AS notifications`);
                volumes = c;
            } catch (e) { volumes = null; }
        }

        const sauvegardes = bk.listerSauvegardes();
        const derniere = sauvegardes[0] || null;
        // « La derniere sauvegarde date de 9 jours » est l'information utile ;
        // « il y a 12 fichiers » ne dit pas si le mecanisme tourne encore.
        const ageJours = derniere
            ? Math.floor((Date.now() - new Date(derniere.at).getTime()) / 86400000) : null;

        let disque = null;
        try {
            const st = fsp.statfsSync ? fsp.statfsSync(process.cwd()) : null;
            if (st) disque = { libre: st.bfree * st.bsize, total: st.blocks * st.bsize };
        } catch (e) { disque = null; }

        const ext = extensions.manifest();
        res.json({
            version: process.env.APP_VERSION || null,
            uptimeSec: Math.round(process.uptime()),
            node: process.version,
            memoireMo: Math.round(process.memoryUsage().rss / 1048576),
            chargeSysteme: os.loadavg ? os.loadavg()[0] : null,
            base, volumes,
            extensions: { total: ext.length, ids: ext.map(e => e.id) },
            sauvegardes: {
                total: sauvegardes.length,
                chiffrees: bk.chiffrementActif(),
                derniere: derniere ? { fichier: derniere.file, at: derniere.at, ageJours } : null,
                dossier: bk.BACKUP_DIR,
                // OPS-03 : la copie hors machine, si BACKUP_COPIE_DIR est posée
                copie: process.env.BACKUP_COPIE_DIR ? (bk.derniereCopie() || { dossier: process.env.BACKUP_COPIE_DIR, le: null }) : null,
                distante: require('../lib/sauvegarde-distante').etat(),   // FEA-05
            },
            disque,
            integrite: require('../lib/integrite-base').dernierEtat(),   // DSK-06
            couvertures: require('../lib/reparation-couvertures').dernierePasse(),   // COV-03
        });
    } catch (e) { next(e); }
}

// GET /api/extensions/:id/log — journal des derniers appels (audit AMEL-68)
// Les compteurs agrégés ne gardent que le DERNIER message d'erreur, écrasé au
// prochain échec : impossible de voir si une source est lente, limitée par
// intermittence, ou franchement cassée. Le journal montre la suite des appels.
async function sourceLog(req, res, next) {
    try {
        const id = req.params.id;
        if (!extensions.get(id) && !extensions.isUninstalled(id))
            return res.status(404).json({ error: 'Source inconnue' });
        const limite = Math.min(Math.max(parseInt(req.query.limit || '20', 10) || 20, 1), health.JOURNAL_MAX);
        const lignes = health.journalDe(id, limite);
        const reussis = lignes.filter(l => l.ok);
        res.json({
            id,
            entries: lignes,
            // Mediane et non moyenne : un seul appel a 30 s (site qui a fini
            // par repondre) ferait passer une source saine pour lente.
            medianMs: reussis.length ? mediane(reussis.map(l => l.ms)) : null,
            okRate: lignes.length ? Math.round((reussis.length / lignes.length) * 100) : null,
            kept: health.JOURNAL_MAX,
        });
    } catch (e) { next(e); }
}
function mediane(a) {
    const t = [...a].sort((x, y) => x - y);
    const m = Math.floor(t.length / 2);
    return t.length % 2 ? t[m] : Math.round((t[m - 1] + t[m]) / 2);
}

// L'installation d'extensions par URL a été retirée : les extensions ne
// sont publiées que par l'admin, via les nouvelles versions de l'app.

// Désinstalle / réinstalle une extension (issue #2). Persistant (survit aux
// mises à jour), le loader ignore les extensions désinstallées.
function uninstall(req, res, next) {
    try {
        const id = String(req.params.id || '');
        if (!extensions.get(id)) return res.status(404).json({ error: 'Extension introuvable ou déjà désinstallée' });
        extensions.uninstall(id);
        res.json({ ok: true, uninstalled: extensions.uninstalledList() });
    } catch (e) { next(e); }
}
function reinstall(req, res, next) {
    try {
        extensions.reinstall(String(req.params.id || ''));
        res.json({ ok: true, uninstalled: extensions.uninstalledList() });
    } catch (e) { next(e); }
}

// ── Catalogue Gutenberg gardé sur place (FEA-10) ─────────────
const catalogue = require('../lib/catalogue-local');
function catalogueLocal(_req, res) { res.json(catalogue.etat()); }
async function telechargerCatalogue(_req, res) {
    try { res.json(await catalogue.telecharger()); }
    catch (e) { res.status(502).json({ error: require('../lib/message-public').messagePublic(e, 'catalogue').message }); }
}
function supprimerCatalogue(_req, res, next) {
    try { res.json(catalogue.supprimer()); } catch (e) { next(e); }
}

// SRC-04 : les réglages propres à une source. Lus par tous (la page dit ce
// qui est en vigueur), changés par un administrateur : ils valent pour
// toute l'instance.
// Une source de Mihon en propose d'autres, gardés par son moteur (SRC-13). Ils
// peuvent contenir un identifiant : seul un administrateur les reçoit.
async function lireReglages(req, res, next) {
    const src = /** @type {any} */ (extensions.get(req.params.id));
    if (!src) return res.status(404).json({ error: 'Source inconnue' });
    const R = require('../lib/reglages-sources');
    const siens = { reglages: R.schema(src), valeurs: R.valeurs(src) };
    try {
        if (!src.reglagesPropres || req.user.role !== 'admin') return res.json({ id: src.id, ...siens });
        // Le moteur éteint ne cache pas les réglages d'Inko.
        const r = await src.reglagesPropres.lire().catch((e) => ({ reglages: [], valeurs: {}, souci: require('../lib/message-public').messagePublic(e, 'réglages').message }));
        res.json({ id: src.id, reglages: [...r.reglages, ...siens.reglages], valeurs: { ...r.valeurs, ...siens.valeurs }, ...(r.souci ? { souci: r.souci } : {}) });
    } catch (e) { next(e); }
}
async function ecrireReglages(req, res, next) {
    const src = /** @type {any} */ (extensions.get(req.params.id));
    if (!src) return res.status(404).json({ error: 'Source inconnue' });
    const R = require('../lib/reglages-sources');
    try {
        const corps = req.body && typeof req.body === 'object' ? req.body : {};
        const propres = Object.fromEntries(Object.entries(corps).filter(([cle]) => cle.startsWith('x:')));
        if (src.reglagesPropres && Object.keys(propres).length) {
            await src.reglagesPropres.ecrire(propres);
            await require('../lib/listes-cache').oublier(src.id);
        }
        res.json({ id: src.id, reglages: R.schema(src), valeurs: R.enregistrer(src, corps) });
    } catch (e) { if (e.status) res.status(e.status).json({ error: e.message }); else next(e); }
}

// ── SRC-02 : les dépôts tiers ────────────────────────────
const depotsListe   = (_req, res) => res.json({ depots: Depots.liste() });
const depotsApercu  = async (req, res, next) => { try { res.json(await Depots.apercu(req.body && req.body.url)); } catch (e) { next(e); } };
const depotsAjouter = async (req, res, next) => {
    try { res.status(201).json(await Depots.ajouter(req.body && req.body.url, req.body && req.body.empreinteCle)); } catch (e) { next(e); }
};
const depotsRetirer = (req, res, next) => { try { Depots.retirer(req.body && req.body.url); res.json({ ok: true }); } catch (e) { next(e); } };

module.exports = {
    depotsListe, depotsApercu, depotsAjouter, depotsRetirer,
    lireReglages, ecrireReglages,
    catalogueLocal, telechargerCatalogue, supprimerCatalogue,
    sourceLog, instanceStatus, journalVersions, checkUpdates, applyUpdates, testSource, bacASable, healthStatus, uninstall, reinstall,
    _internes: { notesEntre, lireCommunaute, getExpectedHashes } };
