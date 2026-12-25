// ============================================================
// lib/synchro-hubs.js — la même bibliothèque sur deux hubs (SAU-09)
// ------------------------------------------------------------
// Un ordinateur à la maison, un NAS, un portable : un compte sur chacun, et
// la lecture de l'un arrive chez l'autre. Un seul des deux travaille : il lit
// les deux bibliothèques, décide (synchro-fusion.js), écrit ici, puis demande
// à l'autre d'écrire. L'autre n'a rien à régler, sinon un jeton d'API.
//
// ── Ne rien perdre ──────────────────────────────────────────
//   · avant la première fois, chaque hub fait une sauvegarde ;
//   · une ligne n'est écrite que si elle est encore telle qu'on l'a lue : ce
//     qui a bougé entre-temps attend le passage suivant ;
//   · beaucoup de suppressions d'un coup : on s'arrête, et on demande.
//
// Ce qui voyage est dans synchro-fusion.js. Les listes, les réglages, les
// fichiers importés et les comptes de services restent à chaque hub.
// ============================================================
'use strict';
const zlib = require('zlib');
const dns = require('dns');
const axios = require('axios');
const { escapeId } = require('mysql2');
const { pool } = require('../config/db');
const coffre = require('./crypto');
const F = require('./synchro-fusion');
const { hoteLocal, normaliser } = require('./adresse-serveur');
const { enTransaction, transactionPerdue } = require('./transaction');

const PERIODE_MS = 30 * 60 * 1000;
const LOT = 1024 * 1024;               // le hub d'en face lit 2 Mo par demande
const EXEMPLES = 12;
// `upstream` : même en 502, le message arrive jusqu'à la page (middleware/errorHandler.js).
const erreur = (message, status = 400, code = undefined) => Object.assign(new Error(message), { status, code, upstream: true });

// ── Lire et écrire des lignes ───────────────────────────────
const nue = (c) => c.replace(/[@#]$/, '');
const colonnes = (t) => [...F.TABLES[t].cle, ...F.TABLES[t].suivi, ...F.TABLES[t].porte];

async function lireTable(uid, t, cx = pool) {
    const def = F.TABLES[t], cols = colonnes(t);
    const [lignes] = await cx.query(`SELECT ${def.numerotee ? '`id` AS `id`, ' : ''}${cols.map((c) => (c.endsWith('@') ? `UNIX_TIMESTAMP(${escapeId(nue(c))}) AS ${escapeId(c, true)}`
        : c.endsWith('#') ? `DATE_FORMAT(${escapeId(nue(c))}, '%Y-%m-%d') AS ${escapeId(c, true)}` : escapeId(c))).join(', ')} FROM ${escapeId(t)} WHERE user_id = ?`, [uid]);
    return lignes;
}
async function photo(uid) {
    const tables = {};
    for (const t of Object.keys(F.TABLES)) tables[t] = (await lireTable(uid, t)).map(({ id, ...l }) => l);
    return { format: F.FORMAT, maintenant: Math.floor(Date.now() / 1000), hub: await require('./identite-hub').hubId(), tables };
}

/**
 * Écrit et efface dans une table, seulement ce qui est encore tel qu'on l'a vu.
 * @returns {Promise<string[]>} les clés laissées de côté : elles ont bougé, ou la base les refuse
 */
async function appliquer(uid, t, { ecrire = [], effacer = [] }) {
    const def = F.TABLES[t];
    if (!def || !Object.prototype.hasOwnProperty.call(F.TABLES, t)) throw erreur('Table inconnue.');
    return enTransaction(async (cx) => {
        const laissees = [];
        const presentes = new Map((await lireTable(uid, t, cx)).map((l) => [F.cleDe(t, l), l]));
        const attendue = (cle, avant) => F.empreinte(t, presentes.get(cle) || null) === (avant ?? null);
        for (const { cle, avant } of effacer) {
            const l = presentes.get(cle);
            if (!l || !attendue(cle, avant)) { if (l) laissees.push(cle); continue; }
            if (def.numerotee) await cx.query(`DELETE FROM ${escapeId(t)} WHERE user_id = ? AND id = ?`, [uid, l.id]);
            else await cx.query(`DELETE FROM ${escapeId(t)} WHERE user_id = ? AND ${def.cle.map((c) => `${escapeId(nue(c))} = ?`).join(' AND ')}`, [uid, ...def.cle.map((c) => l[c])]);
        }
        const cols = colonnes(t);
        // Une fiche déjà là garde ce que ce hub tient seul à jour (sa couverture, son dernier chapitre).
        const horloges = [def.horloge, ...Object.values(def.horlogeDe || {})].filter(Boolean);
        const maj = [...def.suivi, ...horloges].map((c) => `${escapeId(nue(c))} = VALUES(${escapeId(nue(c))})`);
        for (const e of ecrire) {
            const l = e && e.ligne;
            if (!l || typeof l !== 'object') continue;
            const cle = F.cleDe(t, l);
            if (!attendue(cle, e.avant) || (def.numerotee && presentes.has(cle))) { laissees.push(cle); continue; }
            // Une colonne que la fiche ne dit pas prend la valeur prévue par la base.
            const dites = cols.filter((c) => l[c] !== undefined && l[c] !== null);
            try {
                await cx.query(`INSERT INTO ${escapeId(t)} (user_id, ${dites.map((c) => escapeId(nue(c))).join(', ')}) VALUES (?, ${dites.map((c) => (c.endsWith('@') ? 'FROM_UNIXTIME(?)' : '?')).join(', ')})`
                    + (presentes.has(cle) ? ` ON DUPLICATE KEY UPDATE ${maj.filter((m, i) => dites.includes([...def.suivi, ...horloges][i])).join(', ') || 'user_id = user_id'}` : ''),
                [uid, ...dites.map((c) => (typeof l[c] === 'object' ? JSON.stringify(l[c]) : l[c]))]);
                // Un champ vidé là-bas se vide ici aussi.
                const vides = presentes.has(cle) ? def.suivi.filter((c) => l[c] === null && presentes.get(cle)[c] !== null) : [];
                if (vides.length) await cx.query(`UPDATE ${escapeId(t)} SET ${vides.map((c) => `${escapeId(nue(c))} = NULL`).join(', ')} WHERE user_id = ? AND ${def.cle.map((c) => `${escapeId(nue(c))} = ?`).join(' AND ')}`, [uid, ...def.cle.map((c) => l[c])]);
            } catch (x) {
                if (transactionPerdue(x)) throw x;
                laissees.push(cle);
            }
        }
        return laissees;
    });
}

// ── Parler à l'autre hub ────────────────────────────────────
async function demander(lien, method, chemin, data) {
    const local = hoteLocal(new URL(lien.url).hostname);
    let r;
    try {
        r = await axios.request({
            method, url: lien.url + '/api' + chemin, data, timeout: 120000, maxRedirects: 0, maxContentLength: 80 * 1024 * 1024, validateStatus: () => true,
            headers: { Authorization: 'Bearer ' + lien.jeton, 'User-Agent': 'Inko' }, ...(local ? { proxy: false, lookup: dns.lookup } : {}),
        });
    } catch (e) { throw erreur('L’autre hub est injoignable. Vérifie qu’il est allumé.', 502, 'INJOIGNABLE'); }
    if (r.status === 401) throw erreur('L’autre hub refuse ce jeton : il est faux, expiré ou révoqué.', 502, 'JETON_REFUSE');
    if (r.status === 403) throw erreur('Ce jeton est en lecture seule. Crées-en un avec la portée « Lecture et écriture ».', 502, 'JETON_LECTURE');
    if (r.status === 404) throw erreur('Cette adresse répond, mais sans la synchronisation : mets l’autre hub à jour.', 502, 'TROP_VIEUX');
    if (r.status < 200 || r.status > 299 || !r.data || typeof r.data !== 'object') throw erreur(`L’autre hub a répondu par une erreur (${r.status}).`, 502, 'DISTANT');
    return r.data;
}
/** Par paquets : une première synchronisation peut porter des milliers de chapitres. */
async function envoyer(lien, table, { ecrire, effacer }) {
    const laissees = [];
    let paquet = { ecrire: [], effacer: [] }, taille = 0;
    const partir = async () => {
        if (!paquet.ecrire.length && !paquet.effacer.length) return;
        const r = await demander(lien, 'POST', '/me/synchro/appliquer', { table, ...paquet });
        if (Array.isArray(r.laissees)) laissees.push(...r.laissees.map(String));
        paquet = { ecrire: [], effacer: [] }; taille = 0;
    };
    for (const [sorte, liste] of [['effacer', effacer], ['ecrire', ecrire]]) {
        for (const x of liste) {
            const n = Buffer.byteLength(JSON.stringify(x));
            if (n > LOT) { laissees.push(sorte === 'ecrire' ? F.cleDe(table, x.ligne) : x.cle); continue; }
            if (taille + n > LOT) await partir();
            paquet[sorte].push(x); taille += n;
        }
    }
    await partir();
    return laissees;
}

// ── Une synchronisation ─────────────────────────────────────
const enCours = new Map();
async function lienDe(uid) {
    const [[l]] = await pool.query('SELECT * FROM synchro_hubs WHERE user_id = ?', [uid]);
    return l ? { ...l, jeton: coffre.decrypt(l.jeton) || '' } : null;
}
const ouvrirCommun = (b) => { try { return b ? JSON.parse(zlib.gunzipSync(b).toString()) : null; } catch (e) { return null; } };

/** @param {boolean} force  les suppressions en nombre ont été vues et acceptées */
function synchroniser(uid, force = false) {
    if (!enCours.has(uid)) enCours.set(uid, passer(uid, force).finally(() => enCours.delete(uid)));
    return enCours.get(uid);
}
async function passer(uid, force) {
    const lien = await lienDe(uid);
    if (!lien) throw erreur('Aucun autre hub n’est relié.', 404);
    try {
        const debut = Date.now(), labas = await demander(lien, 'GET', '/me/synchro/photo');
        if (labas.format !== F.FORMAT) throw erreur('Les deux hubs n’ont pas la même version d’Inko : mets-les à jour.', 409, 'VERSIONS');
        if (labas.hub !== lien.hub) throw erreur('Un autre Inko répond à cette adresse. Relie-le de nouveau.', 409, 'AUTRE_HUB');
        const decalage = Number(labas.maintenant) - Math.floor((debut + Date.now()) / 2000);
        const commun = ouvrirCommun(lien.commun), premiere = !commun;
        const plans = {};
        for (const t of Object.keys(F.TABLES)) {
            plans[t] = F.fusionner(t, commun && commun[t] ? commun[t] : null, await lireTable(uid, t), Array.isArray(labas.tables?.[t]) ? labas.tables[t] : [], decalage);
        }
        const trop = Object.values(plans).filter(F.tropEffacer);
        if (trop.length && !force) {
            const n = (cote) => Object.values(plans).reduce((s, p) => s + p[cote].effacer.length, 0);
            await noter(uid, { arret: { ici: n('ici'), labas: n('labas') } }, 'Beaucoup de suppressions d’un coup : rien n’a été fait.');
            return etat(uid);
        }
        if (premiere) {
            // Avant de toucher à quoi que ce soit, des deux côtés.
            await require('./backup').runBackup({ etiquette: 'synchro' }).catch(() => { throw erreur('La sauvegarde préalable a échoué : rien n’a été fait. Vérifie l’espace disque.', 503); });
            await demander(lien, 'POST', '/me/synchro/sauvegarder', {});
        }
        const bilan = { recus: 0, envoyes: 0, retires: 0, laissees: 0, conflits: [] }, nouveau = {};
        for (const [t, p] of Object.entries(plans)) {
            const rate = new Set([...await appliquer(uid, t, p.ici), ...await envoyer(lien, t, p.labas)]);
            // Ce qui n'a pas pu s'écrire garde son ancien point commun : le passage suivant le revoit.
            for (const cle of rate) { const b = commun?.[t]?.[cle]; if (b) p.base[cle] = b; else delete p.base[cle]; }
            nouveau[t] = p.base;
            bilan.recus += p.ici.ecrire.length; bilan.envoyes += p.labas.ecrire.length;
            bilan.retires += p.ici.effacer.length + p.labas.effacer.length; bilan.laissees += rate.size;
            bilan.conflits.push(...p.conflits);
        }
        const nombre = bilan.conflits.length;
        bilan.conflits = await nommer(uid, bilan.conflits.slice(0, EXEMPLES));
        await pool.query('UPDATE synchro_hubs SET commun = ?, bilan = ?, erreur = NULL, reussi_le = NOW() WHERE user_id = ?',
            [zlib.gzipSync(JSON.stringify(nouveau)), JSON.stringify({ ...bilan, nombreConflits: nombre, le: new Date().toISOString() }), uid]);
        return etat(uid);
    } catch (e) {
        await noter(uid, null, e.status ? e.message : 'La synchronisation a échoué.');
        throw e;
    }
}
const noter = (uid, bilan, texte) => pool.query('UPDATE synchro_hubs SET bilan = COALESCE(?, bilan), erreur = ? WHERE user_id = ?', [bilan && JSON.stringify(bilan), String(texte).slice(0, 255), uid]);
/** Un conflit se lit par son titre, pas par un identifiant. */
async function nommer(uid, conflits) {
    const ids = [...new Set(conflits.map((c) => String(c.cle)))];
    const [l] = ids.length ? await pool.query('SELECT manga_id, title FROM favorites WHERE user_id = ? AND manga_id IN (?)', [uid, ids]) : [[]];
    const titres = new Map(l.map((x) => [x.manga_id, x.title]));
    return conflits.map((c) => ({ table: c.table, titre: titres.get(String(c.cle)) || String(c.cle), garde: c.garde }));
}

async function etat(uid) {
    const l = await lienDe(uid);
    if (!l) return { relie: false };
    let bilan = null;
    try { bilan = JSON.parse(l.bilan || 'null'); } catch (e) { /* illisible : on n'en dit rien */ }
    return { relie: true, url: l.url, compte: l.compte, bilan, erreur: l.erreur, reussiLe: l.reussi_le, enCours: enCours.has(uid) };
}

async function relier(uid, { url, jeton }) {
    const lien = { url: normaliser(url, false, 'http://192.168.1.20:8080').replace(/\/(api|[\w-]+\.html)$/, ''), jeton: String(jeton || '').trim() };
    if (!lien.jeton) throw erreur('Colle le jeton créé sur l’autre hub.');
    const moi = await demander(lien, 'GET', '/me/synchro');
    if (!moi.hub || !moi.nom) throw erreur('Cette adresse n’est pas celle d’un hub Inko.', 502);
    if (moi.hub === await require('./identite-hub').hubId()) throw erreur('Cette adresse est celle de ce hub-ci. Donne celle de l’autre.');
    // Un jeton en lecture seule se découvre maintenant, pas au milieu d'une écriture.
    await demander(lien, 'POST', '/me/synchro/appliquer', { table: 'favorites', ecrire: [], effacer: [] });
    const avant = await lienDe(uid);
    // Le même hub et le même compte : ce qu'ils avaient en commun reste vrai.
    const garde = avant && avant.hub === moi.hub && avant.compte === moi.nom ? avant.commun : null;
    await pool.query('REPLACE INTO synchro_hubs (user_id, url, hub, compte, jeton, commun) VALUES (?, ?, ?, ?, ?, ?)', [uid, lien.url, moi.hub, String(moi.nom).slice(0, 120), coffre.encrypt(lien.jeton), garde]);
    return synchroniser(uid);
}

// ── Tout seul ───────────────────────────────────────────────
async function passerTous() {
    const [l] = await pool.query("SELECT user_id FROM synchro_hubs WHERE bilan IS NULL OR bilan NOT LIKE '{\"arret\"%'");
    // L'erreur est gardée avec le lien : la page la dira.
    for (const { user_id: uid } of l) await synchroniser(uid).catch(() => {});
}
function demarrer() {
    const passage = () => passerTous().catch((e) => console.warn('[synchro]', e.message));
    setTimeout(passage, 2 * 60 * 1000).unref();
    setInterval(passage, PERIODE_MS).unref();
}

// ── Routes ──────────────────────────────────────────────────
let sauvegardeLe = 0;
const garde = (f) => async (req, res, next) => { try { res.json(await f(req)); } catch (e) { next(e); } };
module.exports = {
    demarrer, passerTous, synchroniser, appliquer, photo, relier, etat,
    // Côté qu'on appelle : avec un jeton d'API.
    qui: garde(async (req) => ({ hub: await require('./identite-hub').hubId(), nom: req.user.username, format: F.FORMAT })),
    servirPhoto: garde((req) => photo(req.user.id)),
    servirAppliquer: garde(async (req) => ({ laissees: await appliquer(req.user.id, String(req.body.table), { ecrire: req.body.ecrire, effacer: req.body.effacer }) })),
    servirSauvegarde: garde(async () => {
        // Une par heure au plus : les sauvegardes d'avant sont gardées en nombre
        // limité, des demandes répétées chasseraient les anciennes.
        if (Date.now() - sauvegardeLe > 3600 * 1000) { await require('./backup').runBackup({ etiquette: 'synchro' }); sauvegardeLe = Date.now(); }
        return { ok: true };
    }),
    // Côté qui règle.
    servirEtat: garde((req) => etat(req.user.id)),
    servirRelier: garde((req) => relier(req.user.id, req.body)),
    servirPassage: garde((req) => synchroniser(req.user.id, req.body.force === true)),
    servirOublier: garde(async (req) => { await pool.query('DELETE FROM synchro_hubs WHERE user_id = ?', [req.user.id]); return { relie: false }; }),
};
