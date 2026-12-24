// ============================================================
// lib/suivi/envois.js — la file d'envoi vers les services de suivi (SUI-06)
// ------------------------------------------------------------
// Un chapitre lu, un statut ou une note posés dans Inko : si la série est
// associée à une fiche, elle entre dans la file, une ligne par série et par
// service. La ligne ne porte pas de valeur, seulement QUOI relire : ce qui part
// est toujours l'état du moment, et dix chapitres lus de suite font un envoi.
//
//   attente → fait
//           → attente, plus tard (panne, limite du service, connexion expirée)
//           → echec (refus, ou huit pannes de suite) : on le montre, on rejoue
//
// Inko ne fait jamais reculer un service tout seul : un chapitre n'est envoyé
// que s'il est plus avancé que là-bas, et une série terminée le reste.
// ============================================================
'use strict';
const { pool } = require('../../config/db');
const S = require('./index');

const CHAMPS = ['statut', 'chapitre', 'note'];
// 1 min, 5 min, 30 min, 2 h, 6 h, puis deux fois par jour.
const DELAIS = [60, 300, 1800, 7200, 21600, 43200, 43200];
const LOT = 60;
// Un envoi fait jusqu'à trois requêtes (session, lecture, écriture) : une série
// toutes les trois secondes reste sous les limites publiées des services.
const rythme = { pause: 3000 };
const enPause = new Map();   // service → instant (ms) avant lequel on ne l'appelle plus

// ── Mettre dans la file ──
const AJOUT = `ON DUPLICATE KEY UPDATE
    champs      = IF(suivi_envois.etat = 'fait', VALUES(champs) + 0, suivi_envois.champs | VALUES(champs)),
    force_envoi = IF(suivi_envois.etat = 'fait', VALUES(force_envoi), GREATEST(suivi_envois.force_envoi, VALUES(force_envoi))),
    distant_id  = VALUES(distant_id), prochain = VALUES(prochain), essais = 0, erreur = NULL,
    marque = suivi_envois.marque + 1, etat = 'attente', modifie_le = CURRENT_TIMESTAMP`;

/**
 * Quelque chose a changé pour cette série. Ne lève jamais et ne s'attend pas :
 * la lecture ne dépend pas d'un service de suivi.
 * @param {number} uid @param {string} mangaId @param {'statut'|'chapitre'|'note'} champ
 */
async function signaler(uid, mangaId, champ) {
    try {
        const [r] = await pool.query(
            `INSERT INTO suivi_envois (user_id, service, manga_id, source, distant_id, champs, prochain)
             SELECT l.user_id, l.service, l.manga_id, l.source, l.distant_id, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 5 SECOND)
             FROM suivi_liens l JOIN suivi_comptes c ON c.user_id = l.user_id AND c.service = l.service AND c.auto = 1
             WHERE l.user_id = ? AND l.manga_id = ? ${AJOUT}`, [champ, uid, String(mangaId)]);
        if (r.affectedRows) reveiller();
    } catch (e) { console.warn('[suivi] mise en file impossible :', e.code || e.message); }
}

/** « Tout envoyer » : les valeurs d'Inko, telles quelles, même en arrière. */
async function envoyer(uid, service, series) {
    S.service(service);
    let n = 0;
    for (const x of (Array.isArray(series) ? series : []).slice(0, 1000)) {
        if (!x || !x.mangaId) continue;
        const [r] = await pool.query(
            `INSERT INTO suivi_envois (user_id, service, manga_id, source, distant_id, champs, force_envoi, prochain)
             SELECT user_id, service, manga_id, source, distant_id, 'statut,chapitre,note', 1, CURRENT_TIMESTAMP
             FROM suivi_liens WHERE user_id = ? AND service = ? AND manga_id = ? AND source = ? ${AJOUT}`,
            [uid, service, String(x.mangaId), String(x.source || '')]);
        if (r.affectedRows) n++;
    }
    if (n) reveiller(200);
    return n;
}

// ── Que faut-il envoyer ? ──
const memeNote = (a, b) => Math.round((a ?? 0) * 2) === Math.round((b ?? 0) * 2);
/**
 * Les champs à écrire, d'après l'état d'Inko et l'entrée du service. Pure.
 * @param {{statut?:string|null, chapitre?:number|null, note?:number|null}} inko
 * @param {object|null} distante  l'entrée du service, ou null s'il n'a pas la série
 * @param {string[]} champs       ce qui a changé dans Inko
 */
function aEnvoyer(inko, distante, champs, force = false) {
    const d = distante || {}, e = {};
    const veut = (c) => champs.includes(c) && inko[c] != null;
    if (veut('chapitre') && (force ? inko.chapitre !== (d.chapitre ?? 0) : inko.chapitre > (d.chapitre ?? 0))) e.chapitre = inko.chapitre;
    if (veut('note') && !memeNote(inko.note, d.note)) e.note = inko.note;
    if (veut('statut') && inko.statut !== d.statut) e.statut = inko.statut;
    // Lire fait passer « à lire » ou « en pause » en « en cours » ; une série
    // terminée ou abandonnée là-bas ne change que si on le dit dans Inko.
    else if (e.chapitre !== undefined && !['reading', 'completed', 'dropped'].includes(d.statut)) e.statut = inko.statut === 'completed' ? 'completed' : 'reading';
    if (!distante && Object.keys(e).length && !e.statut) e.statut = inko.statut || 'reading';
    return e;
}

async function etatInko(uid, mangaId) {
    const [[f]] = await pool.query('SELECT status FROM favorites WHERE user_id = ? AND manga_id = ? LIMIT 1', [uid, mangaId]);
    const [[c]] = await pool.query('SELECT MAX(chapter_number) AS n FROM read_chapters WHERE user_id = ? AND manga_id = ?', [uid, mangaId]);
    const [[n]] = await pool.query('SELECT rating FROM ratings WHERE user_id = ? AND manga_id = ?', [uid, mangaId]);
    return { statut: f?.status || null, chapitre: c.n == null ? null : Math.floor(Number(c.n)), note: n ? Number(n.rating) : null };
}

// ── Vider la file ──
async function traiter(l) {
    // `marque` a bougé pendant l'envoi : un chapitre de plus a été lu, la ligne reste à faire.
    const finir = (sql, valeurs) => pool.query(`UPDATE suivi_envois SET ${sql}, modifie_le = CURRENT_TIMESTAMP WHERE id = ? AND marque = ?`, [...valeurs, l.id, l.marque]);
    try {
        const garde = S.service(l.service).capacites;
        const champs = String(l.champs).split(',').filter((c) => garde.includes(c));
        const e = aEnvoyer(await etatInko(l.user_id, l.manga_id), await S.lire(l.user_id, l.service, l.distant_id), champs, !!l.force_envoi);
        if (Object.keys(e).length) await S.ecrire(l.user_id, l.service, l.distant_id, e);
        await finir("etat = 'fait', essais = 0, erreur = NULL, force_envoi = 0, envoye = ?", [JSON.stringify(e)]);
        return 'fait';
    } catch (e) {
        const message = String(e.code && e.message || 'L’envoi a échoué.').slice(0, 255);
        // La limite du service n'est pas une panne : on attend ce qu'il demande, tous comptes confondus.
        if (e.attendre) {
            enPause.set(l.service, Date.now() + e.attendre * 1000);
            await finir('erreur = ?, prochain = DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? SECOND)', [message, e.attendre]);
            return 'pause';
        }
        // Le compte passe « à reconnecter » : la ligne attend, et repartira toute seule.
        if (e.code === 'RECONNECTER') { await finir('erreur = ?', [message]); return 'compte'; }
        const essais = l.essais + 1;
        const definitif = (e.code && e.code !== 'DISTANT') || essais > DELAIS.length;
        await finir(`etat = '${definitif ? 'echec' : 'attente'}', essais = ?, erreur = ?, prochain = DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? SECOND)`,
            [essais, message, DELAIS[Math.min(essais, DELAIS.length) - 1]]);
        return definitif ? 'echec' : 'panne';
    }
}

let enCours = null;
/** Un passage : ce qui est dû, service par service, en parallèle entre eux. */
function tourner() {
    if (!enCours) enCours = passage().finally(() => { enCours = null; });
    return enCours;
}
async function passage() {
    const [dus] = await pool.query(
        `SELECT e.* FROM suivi_envois e JOIN suivi_comptes c ON c.user_id = e.user_id AND c.service = e.service AND c.etat = 'ok'
         WHERE e.etat = 'attente' AND e.prochain <= CURRENT_TIMESTAMP ORDER BY e.prochain, e.id LIMIT ?`, [LOT]);
    const par = new Map();
    for (const l of dus) { if (!par.has(l.service)) par.set(l.service, []); par.get(l.service).push(l); }
    const bilan = { fait: 0, panne: 0, echec: 0, pause: 0, compte: 0 };
    await Promise.all([...par].map(async ([service, lignes]) => {
        if ((enPause.get(service) || 0) > Date.now()) return;
        const comptes = new Set();   // un compte qui vient d'expirer : ses autres lignes échoueraient pareil
        for (const [i, l] of lignes.entries()) {
            if (comptes.has(l.user_id)) continue;
            if (i) await new Promise((r) => { setTimeout(r, rythme.pause); });
            const r = await traiter(l);
            bilan[r]++;
            if (r === 'compte') comptes.add(l.user_id);
            if (r === 'pause') return;
        }
    }));
    if (dus.length === LOT) reveiller();
    return bilan;
}

// ── Voir, rejouer, retirer ──
async function lister(uid) {
    const [l] = await pool.query(
        `SELECT e.id, e.service, e.manga_id, e.source, e.etat, e.essais, e.erreur, e.envoye, e.modifie_le,
                GREATEST(0, TIMESTAMPDIFF(SECOND, CURRENT_TIMESTAMP, e.prochain)) AS dans,
                COALESCE(f.title, l.distant_titre, e.manga_id) AS titre, f.cover
         FROM suivi_envois e
         LEFT JOIN favorites f ON f.user_id = e.user_id AND f.manga_id = e.manga_id
         LEFT JOIN suivi_liens l ON l.user_id = e.user_id AND l.service = e.service AND l.manga_id = e.manga_id AND l.source = e.source
         WHERE e.user_id = ? ORDER BY FIELD(e.etat, 'echec', 'attente', 'fait'), e.modifie_le DESC, e.id DESC LIMIT 300`, [uid]);
    return l.map((x) => {
        let envoye = null;
        try { envoye = x.envoye ? JSON.parse(x.envoye) : null; } catch (e) { envoye = null; }
        return { id: x.id, service: x.service, mangaId: x.manga_id, source: x.source, titre: x.titre, cover: x.cover || null,
            etat: x.etat, essais: x.essais, erreur: x.erreur, dans: Number(x.dans), envoye, le: x.modifie_le };
    });
}
/** Une ligne par son `id`, ou tous les échecs (d'un service, ou de tous). */
async function rejouer(uid, /** @type {any} */ { id, service } = {}) {
    const [r] = await pool.query(
        `UPDATE suivi_envois SET etat = 'attente', essais = 0, erreur = NULL, prochain = CURRENT_TIMESTAMP, marque = marque + 1, modifie_le = CURRENT_TIMESTAMP
         WHERE user_id = ? ${id ? 'AND id = ?' : `AND (etat = 'echec' OR (etat = 'attente' AND essais > 0))${service ? ' AND service = ?' : ''}`}`,
        [uid, ...(id ? [id] : service ? [service] : [])]);
    if (r.affectedRows) reveiller(200);
    return r.affectedRows;
}
const retirer = async (uid, id) => (await pool.query('DELETE FROM suivi_envois WHERE user_id = ? AND id = ?', [uid, id]))[0].affectedRows;
const regler = async (uid, service, auto) => {
    S.service(service);
    return (await pool.query('UPDATE suivi_comptes SET auto = ? WHERE user_id = ? AND service = ?', [auto ? 1 : 0, uid, service]))[0].affectedRows;
};

// ── Le tour de garde ──
let demarre = false, reveil = null;
const surveiller = () => tourner().catch((e) => console.warn('[suivi] file d’envoi :', e.code || e.message));
function reveiller(delai = 6000) {
    if (!demarre || reveil) return;
    reveil = setTimeout(() => { reveil = null; surveiller(); }, delai);
    reveil.unref();
}
function demarrer() {
    demarre = true;
    setInterval(surveiller, 60 * 1000).unref();
    // Ce qui est parti reste visible un mois.
    const menage = () => pool.query("DELETE FROM suivi_envois WHERE etat = 'fait' AND modifie_le < CURRENT_TIMESTAMP - INTERVAL 30 DAY").catch(() => { /* base arrêtée : au prochain tour */ });
    setInterval(menage, 24 * 3600 * 1000).unref();
}

module.exports = { CHAMPS, signaler, envoyer, aEnvoyer, tourner, lister, rejouer, retirer, regler, demarrer, _rythme: rythme, _enPause: enPause };
