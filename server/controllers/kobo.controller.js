// ============================================================
// kobo.controller.js — INT-05 : la synchronisation d'une liseuse Kobo
// ------------------------------------------------------------
// Dans « .kobo/Kobo/Kobo eReader.conf », la ligne api_endpoint reçoit
// l'adresse d'Inko. La liseuse y prend les EPUB importés, les couvertures, et
// y laisse la page où l'on en est.
//
// ── Un jeton par liseuse, dans l'adresse ────────────────────
// La Kobo ne sait pas s'identifier autrement. Le jeton n'ouvre que ces
// adresses, il est montré une fois, gardé en empreinte, et se retire seul.
//
// ── Les pages ───────────────────────────────────────────────
// Elles se gardent avec celles de KOReader (koreader_progress) : une Kobo, une
// liseuse sous KOReader et le lecteur d'Inko reprennent ainsi au même chapitre.
//
// ── Rien ne part chez Kobo ──────────────────────────────────
// Tant que l'adresse d'Inko est en place, les achats de la boutique Kobo ne se
// synchronisent plus. L'écran de réglage le dit avant de donner la ligne.
// ============================================================
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const { pool } = require('../config/db');
const K = require('../lib/kobo');
const { empreinte, liens, nomLisible } = require('./opds.controller');

const MAX_LISEUSES = 5;
const JETON = /^[0-9a-f]{48}$/;

// ── Réglages, depuis l'application (session ordinaire) ──

// GET /me/kobo
async function lister(req, res, next) {
    try {
        const [l] = await pool.query(
            `SELECT a.id, a.nom, a.created_at, a.last_used_at, (SELECT COUNT(*) FROM kobo_livres k WHERE k.acces_id = a.id AND k.retire = 0) AS livres
               FROM kobo_acces a WHERE a.user_id = ? ORDER BY a.id`, [req.user.id]);
        res.json({ liseuses: l.map((x) => ({ id: x.id, nom: x.nom, creeLe: x.created_at, vueLe: x.last_used_at, livres: Number(x.livres) })), max: MAX_LISEUSES });
    } catch (e) { next(e); }
}

// POST /me/kobo — { nom } : une liseuse de plus ; son adresse est rendue UNE fois.
async function ajouter(req, res, next) {
    try {
        const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM kobo_acces WHERE user_id = ?', [req.user.id]);
        if (n >= MAX_LISEUSES) return res.status(409).json({ error: `Cinq liseuses au plus : retires-en une d’abord.` });
        const jeton = crypto.randomBytes(24).toString('hex');
        const nom = String(req.body.nom || '').trim().slice(0, 60) || 'Kobo';
        const [r] = await pool.query('INSERT INTO kobo_acces (user_id, nom, token_hash) VALUES (?, ?, ?)', [req.user.id, nom, empreinte(jeton)]);
        res.status(201).json({ id: r.insertId, nom, chemin: `/api/kobo/${jeton}`, liens: liens(req).map((a) => a.replace(/\/opds$/, `/kobo/${jeton}`)) });
    } catch (e) { next(e); }
}

// DELETE /me/kobo/:id
async function retirer(req, res, next) {
    try {
        const [r] = await pool.query('DELETE FROM kobo_acces WHERE id = ? AND user_id = ?', [parseInt(req.params.id, 10) || 0, req.user.id]);
        if (!r.affectedRows) return res.status(404).json({ error: 'Liseuse introuvable' });
        res.json({ ok: true });
    } catch (e) { next(e); }
}

// ── La liseuse ──

/**
 * L'adresse par laquelle la liseuse est arrivée. Une Kobo oublie le port dans
 * l'en-tête Host : sans ce rappel, couvertures et livres étaient demandés au
 * port 80. Derrière un serveur mandataire, c'est lui qui dit l'adresse.
 */
function baseDe(req) {
    const relaye = !!req.headers['x-forwarded-host'] || !!req.headers['x-forwarded-proto'];
    let hote = String((relaye && req.headers['x-forwarded-host']) || req.headers.host || '').split(',')[0].trim();
    if (!/^[\w.[\]:-]+$/.test(hote)) hote = '127.0.0.1';
    if (!relaye && !/:\d+$/.test(hote)) hote += ':' + req.socket.localPort;
    return `${req.protocol}://${hote}/api/kobo/${req.params.jeton}`;
}

async function authKobo(req, res, next) {
    const refuser = () => res.status(401).json({ ResponseStatus: { ErrorCode: 'Unauthorized', Message: 'Unauthorized' } });
    if (!JETON.test(req.params.jeton)) return refuser();
    try {
        const [[a]] = await pool.query(
            'SELECT a.id, a.lot, u.id AS uid, u.username, u.banned FROM kobo_acces a JOIN users u ON u.id = a.user_id WHERE a.token_hash = ?', [empreinte(req.params.jeton)]);
        if (!a || a.banned) return refuser();
        req.user = { id: a.uid, username: a.username };
        req.kobo = { id: a.id, lot: a.lot, base: baseDe(req) };
        pool.query('UPDATE kobo_acces SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?', [a.id]).catch(() => {});
        next();
    } catch (e) { next(e); }
}

function initialiser(req, res) {
    res.set('x-kobo-apitoken', 'e30=').json({ Resources: K.ressources(req.kobo.base) });
}
// Le vrai jeton est dans l'adresse ; la liseuse en veut deux à elle, qu'elle rend sans qu'on s'en serve.
function identifier(req, res) {
    const hasard = () => crypto.randomBytes(24).toString('base64url');
    res.json({ AccessToken: hasard(), RefreshToken: hasard(), TokenType: 'Bearer', TrackingId: crypto.randomUUID(), UserKey: String((req.body && req.body.UserKey) || '').slice(0, 200) });
}

const COLONNES = 'id, title, size, meta, created_at, koreader_md5, MD5(COALESCE(cover, \'\')) AS couverture';
function habiller(userId, l) { l.uuid = K.uuidDe(userId, l); l.empreinte = K.empreinte(l); return l; }

/** Où l'on en est dans chaque livre : la page la plus récente, d'Inko ou d'une liseuse. */
async function positions(userId, livres) {
    const { positionsInko } = require('./koreader.controller');
    const ko = require('../lib/koreader');
    const [recues] = await pool.query('SELECT document, progress, percentage, updated_at FROM koreader_progress WHERE user_id = ?', [userId]);
    const par = new Map(recues.map((r) => [r.document, r]));
    const inko = await positionsInko(userId);
    for (const l of livres) {
        l.ou = null;
        const r = l.koreader_md5 && par.get(l.koreader_md5), p = inko[String(l.id)], c = p && ko.versKoreader(p);
        if (r) l.ou = { part: Number(r.percentage), progres: r.progress, le: Number(r.updated_at) * 1000 };
        if (c && Number(p.at) > (l.ou ? l.ou.le + 999 : 0)) l.ou = { part: c.percentage, progres: c.progress, le: Number(p.at) };
        l.etatLe = l.ou ? Math.floor(l.ou.le / 1000) : 0;
    }
    return livres;
}
async function mesLivres(userId) {
    await require('./koreader.controller').completerEmpreintes(userId);
    const [l] = await pool.query(`SELECT ${COLONNES} FROM local_imports WHERE user_id = ? AND type = 'epub' ORDER BY id`, [userId]);
    return positions(userId, l.map((x) => habiller(userId, x)));
}
/** Les parties du livre, dans l'ordre ; vide si le fichier ne s'ouvre pas. */
async function partiesDe(userId, id) {
    try {
        const f = await require('./local.controller').cheminLocal(userId, id);
        return f && f.abs ? require('../lib/epub-lecture').ouvrir(f.abs).parties : [];
    } catch (e) { return []; }
}
async function lecture(userId, l) {
    if (!l.ou) return K.etatDeLecture(l.uuid, null, l.created_at);
    const n = /DocFragment\[(\d+)\]/.exec(l.ou.progres || '');
    const parties = n ? await partiesDe(userId, l.id) : [];
    return K.etatDeLecture(l.uuid, { part: l.ou.part, le: l.ou.le, partie: (n && parties[Number(n[1]) - 1]) || null }, l.created_at);
}

// GET /v1/library/sync
async function synchroniser(req, res, next) {
    try {
        const { id: acces, lot: dernier, base } = req.kobo, uid = req.user.id;
        const recu = K.lireJeton(req.headers['x-kobo-synctoken'], acces, dernier);
        const livres = await mesLivres(uid);
        const [envoyes] = await pool.query('SELECT uuid, empreinte, lot, retire, etat_le FROM kobo_livres WHERE acces_id = ?', [acces]);
        const { envois, oublier } = K.comparer(livres, envoyes, recu);
        if (oublier.length) await pool.query('DELETE FROM kobo_livres WHERE acces_id = ? AND uuid IN (?)', [acces, oublier]);
        const lot = envois.slice(0, K.PAR_LOT), numero = dernier + (lot.length ? 1 : 0), corps = [], lignes = [];
        for (const { quoi, uuid, livre: l } of lot) {
            if (quoi === 'retire') {
                corps.push({ ChangedEntitlement: { BookEntitlement: K.droit(uuid, { cree: Date.now(), modifie: Date.now(), retire: true }) } });
                lignes.push([acces, uuid, 0, '', numero, 1, 0]);
                continue;
            }
            const etat = await lecture(uid, l);
            const livre = { BookEntitlement: K.droit(uuid, { cree: l.created_at, modifie: quoi === 'change' ? Date.now() : l.created_at }), BookMetadata: K.fiche(l, base) };
            if (quoi === 'lecture') corps.push({ ChangedReadingState: { ReadingState: etat } });
            else if (quoi === 'change') corps.push({ ChangedEntitlement: livre });
            else corps.push({ NewEntitlement: { ...livre, ReadingState: etat } });
            // Une fiche changée part sans la page : si elle a bougé aussi, elle suit au tour d'après.
            const avant = quoi === 'change' ? Number((envoyes.find((e) => e.uuid === uuid) || {}).etat_le) || 0 : l.etatLe;
            lignes.push([acces, uuid, l.id, l.empreinte, numero, 0, avant]);
        }
        if (lignes.length) {
            await pool.query(
                `INSERT INTO kobo_livres (acces_id, uuid, import_id, empreinte, lot, retire, etat_le) VALUES ?
                 ON DUPLICATE KEY UPDATE import_id = VALUES(import_id), empreinte = VALUES(empreinte), lot = VALUES(lot), retire = VALUES(retire), etat_le = VALUES(etat_le)`, [lignes]);
            await pool.query('UPDATE kobo_acces SET lot = GREATEST(lot, ?) WHERE id = ?', [numero, acces]);
        }
        res.set('x-kobo-synctoken', K.ecrireJeton(acces, numero));
        if (envois.length > lot.length) res.set('x-kobo-sync', 'continue');
        res.json(corps);
    } catch (e) { next(e); }
}

/** Le livre que nomme l'adresse, s'il a été envoyé à cette liseuse. */
async function leLivre(req) {
    if (!K.UUID.test(req.params.uuid)) return null;
    const [[l]] = await pool.query(
        `SELECT ${COLONNES} FROM local_imports WHERE user_id = ? AND type = 'epub' AND id = (SELECT import_id FROM kobo_livres WHERE acces_id = ? AND uuid = ?)`,
        [req.user.id, req.kobo.id, req.params.uuid.toLowerCase()]);
    return l ? habiller(req.user.id, l) : null;
}
const avecLivre = (suite) => async (req, res, next) => {
    try {
        const l = await leLivre(req);
        if (!l) return res.status(404).json({ ResponseStatus: { ErrorCode: 'NotFound', Message: 'NotFound' } });
        await suite(req, res, l, next);
    } catch (e) { next(e); }
};

const metadonnees = avecLivre(async (req, res, l) => { res.json([K.fiche(l, req.kobo.base)]); });
const lireLecture = avecLivre(async (req, res, l) => { await positions(req.user.id, [l]); res.json([await lecture(req.user.id, l)]); });

// PUT /v1/library/:uuid/state
const garderLecture = avecLivre(async (req, res, l) => {
    const recu = (req.body && Array.isArray(req.body.ReadingStates) && req.body.ReadingStates[0]) || null;
    if (!recu) return res.status(400).json({ RequestResult: 'Failure' });
    const parties = await partiesDe(req.user.id, l.id);
    const e = l.koreader_md5 && parties.length ? K.lireEtat(recu, parties, Date.now()) : null;
    if (e) {
        const quand = Math.floor(e.le / 1000);
        // La page la plus récente gagne : une liseuse restée hors ligne ne ramène pas en arrière.
        // « updated_at » en dernier : MySQL relit les colonnes déjà changées de la ligne.
        await pool.query(
            `INSERT INTO koreader_progress (user_id, document, progress, percentage, device, device_id, updated_at) VALUES (?, ?, ?, ?, 'Kobo', ?, ?)
             ON DUPLICATE KEY UPDATE progress = IF(VALUES(updated_at) >= updated_at, VALUES(progress), progress), percentage = IF(VALUES(updated_at) >= updated_at, VALUES(percentage), percentage),
                 device = IF(VALUES(updated_at) >= updated_at, VALUES(device), device), device_id = IF(VALUES(updated_at) >= updated_at, VALUES(device_id), device_id), updated_at = GREATEST(updated_at, VALUES(updated_at))`,
            [req.user.id, l.koreader_md5, `/body/DocFragment[${e.rang + 1}]/body`, e.part, `kobo-${req.kobo.id}`, quand]);
        await pool.query('UPDATE kobo_livres SET etat_le = GREATEST(etat_le, ?) WHERE acces_id = ? AND uuid = ?', [quand, req.kobo.id, l.uuid]);
    }
    const ok = { Result: 'Success' };
    res.json({ RequestResult: 'Success', UpdateResults: [{ EntitlementId: l.uuid, CurrentBookmarkResult: ok, StatisticsResult: ok, StatusInfoResult: ok }] });
});

// DELETE /v1/library/:uuid — retiré de la liseuse. Il reste dans Inko.
async function supprimer(req, res, next) {
    try {
        if (K.UUID.test(req.params.uuid)) await pool.query('UPDATE kobo_livres SET retire = 2 WHERE acces_id = ? AND uuid = ?', [req.kobo.id, req.params.uuid.toLowerCase()]);
        res.status(204).end();
    } catch (e) { next(e); }
}

const fichier = avecLivre(async (req, res, l, next) => {
    const f = await require('./local.controller').cheminLocal(req.user.id, l.id);
    if (!f || !f.abs || !fs.existsSync(f.abs)) return res.status(404).end();
    res.download(f.abs, nomLisible(l.title, 'epub'), { headers: { 'Content-Type': 'application/epub+zip' } }, (err) => { if (err && !res.headersSent) next(err); });
});
const couverture = avecLivre(async (req, res, l) => {
    const [[c]] = await pool.query('SELECT cover FROM local_imports WHERE id = ? AND user_id = ?', [l.id, req.user.id]);
    const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String((c && c.cover) || ''));
    if (m) return res.type(m[1]).send(Buffer.from(m[2], 'base64'));
    // Un livre venu d'un dossier surveillé n'a pas de vignette : celle du fichier.
    try {
        const f = await require('./local.controller').cheminLocal(req.user.id, l.id);
        const livre = require('../lib/epub-lecture').ouvrir(f.abs), image = livre.fiche.couverture && livre.image(livre.fiche.couverture);
        const type = image && require('../lib/type-image').typeImage(image);
        if (type) return res.type(type).send(image);
    } catch (e) { /* pas de couverture */ }
    res.status(404).end();
});

// Ce que la liseuse demande pour la boutique : une réponse vide, et elle passe à la suite.
const avantages = (req, res) => res.json({ Benefits: {} });
const essais = (req, res) => res.json({ Result: 'Success', TestKey: '', Tests: {} });
const rien = (req, res) => res.json({});

module.exports = { lister, ajouter, retirer, authKobo, initialiser, identifier, synchroniser, metadonnees, lireLecture, garderLecture, supprimer, fichier, couverture, avantages, essais, rien, _baseDe: baseDe };
