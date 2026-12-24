// ============================================================
// lib/controle-sources.js — le contrôle quotidien des sources (SRC-11)
// ------------------------------------------------------------
// La santé des sources (`source-health.js`, `sante-historique.js`) se nourrit
// des lectures réelles : une source que personne n'a ouverte depuis trois
// jours peut être cassée sans que rien ne le dise. Le lecteur s'en aperçoit
// le premier, au moment où il voulait lire.
//
// Une fois par jour, le hub interroge donc chaque source installée avec le
// test léger de la page Sources (une liste, un résultat). Il garde le
// résultat du dernier passage et prévient les administrateurs quand une
// source qui répondait ne répond plus — une seule fois par panne, pas chaque
// jour tant qu'elle dure. Le retour à la normale est dit aussi.
//
// Rien n'est envoyé ailleurs que vers les sites des sources eux-mêmes.
// `CONTROLE_SOURCES=0` coupe le contrôle.
// ============================================================
'use strict';

const UN_JOUR = 24 * 3600 * 1000;
const PREMIER_PASSAGE_MS = 30 * 60 * 1000;   // après le démarrage : pas pendant l'ouverture
const CLE = 'controle_sources';

/** Classe le résultat d'un test : ok, vide ou panne, avec une cause lisible. */
function classer(resultat, erreur, cause = require('./sante-historique').cause) {
    if (erreur) return { etat: 'panne', cause: cause(erreur && erreur.message ? erreur.message : String(erreur)) };
    if (!resultat || !(resultat.count > 0)) return { etat: 'vide', cause: cause('', { vide: true }) };
    return { etat: 'ok', cause: null };
}

/**
 * Ce qui a changé depuis le passage précédent : les sources tombées et
 * celles revenues. Une source déjà en panne la veille n'est pas redite.
 */
function changements(avant, apres) {
    const precedents = new Map((avant || []).map((s) => [s.id, s.etat]));
    const tombees = [];
    const revenues = [];
    for (const s of apres) {
        const p = precedents.get(s.id);
        if (s.etat !== 'ok' && (p === 'ok' || p === undefined)) tombees.push(s);
        if (s.etat === 'ok' && p && p !== 'ok') revenues.push(s);
    }
    return { tombees, revenues };
}

/** Interroge les sources une par une : jamais deux sites en rafale. */
async function controler({ sources, tester, maintenant = Date.now }) {
    const lignes = [];
    for (const src of sources) {
        const t0 = maintenant();
        let r = null;
        let err = null;
        try { r = await tester(src); } catch (e) { err = e; }
        lignes.push({ id: src.id, nom: src.name || src.id, ...classer(r, err), ms: maintenant() - t0 });
    }
    return { le: maintenant(), sources: lignes };
}

async function lire(pool) {
    try {
        const [[r]] = await pool.query('SELECT v FROM app_settings WHERE k = ?', [CLE]);
        const v = r ? JSON.parse(r.v) : null;
        return v && Array.isArray(v.sources) ? v : null;
    } catch (e) { return null; }
}

async function garder(pool, rapport) {
    await pool.query('INSERT INTO app_settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [CLE, JSON.stringify(rapport)]);
}

/** Notification aux administrateurs : une phrase par source. */
function message({ tombees, revenues }) {
    if (!tombees.length && !revenues.length) return null;
    const noms = (l) => l.map((s) => s.nom).join(', ');
    if (tombees.length) {
        const detail = tombees.length === 1 ? ` ${tombees[0].cause}` : '';
        return {
            title: tombees.length === 1 ? `La source ${tombees[0].nom} ne répond plus` : `${tombees.length} sources ne répondent plus`,
            body: (tombees.length === 1 ? 'Relevé au contrôle quotidien.' + detail : `Relevé au contrôle quotidien : ${noms(tombees)}.`)
                + (revenues.length ? ` De nouveau disponible : ${noms(revenues)}.` : '') + ' Le détail est dans Sources.',
        };
    }
    return {
        title: revenues.length === 1 ? `La source ${revenues[0].nom} répond de nouveau` : `${revenues.length} sources répondent de nouveau`,
        body: `De nouveau disponible : ${noms(revenues)}.`,
    };
}

async function prevenir(pool, ch, notifier = require('./notify').createNotification) {
    const m = message(ch);
    if (!m) return 0;
    const [admins] = await pool.query("SELECT id FROM users WHERE role = 'admin' AND COALESCE(banned, 0) = 0");
    for (const a of admins) {
        await notifier(a.id, { type: 'source', ...m, link: '/sources.html#controle' }).catch(() => {});
    }
    return admins.length;
}

let enCours = null;
/** Un passage complet : test, comparaison, alerte, enregistrement. */
function passer(/** @type {any} */ { pool = require('../config/db').pool, sources, tester, notifier } = {}) {
    if (enCours) return enCours;
    enCours = (async () => {
        const ext = require('../extensions/loader');
        const health = require('./source-health');
        const liste = sources || ext.getAll().filter((s) => !ext.isUninstalled(s.id));
        const avant = await lire(pool);
        const rapport = await controler({ sources: liste, tester: tester || ((s) => health.test(s)) });
        const ch = changements(avant && avant.sources, rapport.sources);
        await garder(pool, rapport);
        await prevenir(pool, ch, notifier);
        return rapport;
    })().finally(() => { enCours = null; });
    return enCours;
}

function demarrer() {
    if (process.env.CONTROLE_SOURCES === '0') return;
    const go = () => passer().catch((e) => console.warn('[sources] contrôle quotidien impossible :', e.message));
    setTimeout(go, PREMIER_PASSAGE_MS).unref();
    setInterval(go, UN_JOUR).unref();
}

// GET /api/extensions/controle — le dernier passage (null s'il n'y en a pas eu).
async function servirLecture(_req, res, next) {
    try { res.json({ rapport: await lire(require('../config/db').pool), enCours: !!enCours, periodeMs: UN_JOUR }); } catch (e) { next(e); }
}
// POST /api/extensions/controle — lancer le contrôle maintenant (administrateur).
// La réponse part tout de suite : interroger chaque site à tour de rôle prend
// parfois plusieurs minutes, plus que ce qu'attend un navigateur ou un relais.
// La page relit ensuite le rapport avec le GET.
function servirLancement(_req, res) {
    passer().catch((e) => console.warn('[sources] contrôle demandé impossible :', e.message));
    res.status(202).json({ enCours: true });
}

module.exports = { servirLecture, servirLancement, classer, changements, controler, message, prevenir, lire, passer, demarrer, CLE };
