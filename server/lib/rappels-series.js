// lib/rappels-series.js — rappels par série (BIB-21)
//
// « Reprends dans deux semaines », « attends qu'il y ait dix chapitres » :
// deux façons de mettre une série de côté sans l'oublier. Le rappel vit sur
// la ligne du favori (migration 49) ; un passage toutes les heures envoie
// ceux qui sont échus, puis les efface : un rappel ne sonne qu'une fois.
'use strict';

const UNE_HEURE = 60 * 60 * 1000;

/**
 * Le rappel d'un favori est-il échu ?
 * @param {{rappel_le?:Date|string|null, rappel_chapitres?:number|null, unread_count?:number|null}} r
 * @param {number} maintenant  horodatage en millisecondes
 */
function echu(r, maintenant = Date.now()) {
    if (r.rappel_le) {
        const t = new Date(r.rappel_le).getTime();
        return Number.isFinite(t) && t <= maintenant;
    }
    if (r.rappel_chapitres) return Number(r.unread_count) >= Number(r.rappel_chapitres);
    return false;
}

/** Le texte de la notification. */
function message(r) {
    const titre = r.title || 'une série';
    const corps = r.rappel_chapitres
        ? `${Number(r.unread_count)} chapitres t'attendent, comme tu l'avais demandé.`
        : 'Tu avais demandé à y revenir aujourd\'hui.';
    return {
        type: 'rappel_serie', groupKey: 'rappel:' + r.manga_id,
        title: `Reprends « ${titre} »`,
        body: corps,
        link: `/serie.html?id=${encodeURIComponent(r.manga_id)}&source=${encodeURIComponent(r.source || 'mangadex')}`,
        image: r.cover || null,
    };
}

async function passer({ pool = require('../config/db').pool, notifier = require('./notify').createNotification, maintenant = Date.now() } = {}) {
    const [rows] = await pool.query(
        `SELECT user_id, manga_id, source, title, cover, unread_count, rappel_le, rappel_chapitres
         FROM favorites WHERE rappel_le IS NOT NULL OR rappel_chapitres IS NOT NULL`);
    let envoyes = 0;
    for (const r of rows) {
        if (!echu(r, maintenant)) continue;
        // Effacé AVANT d'envoyer : deux passages qui se chevauchent
        // n'envoient pas deux fois le même rappel.
        const [res] = await pool.query(
            `UPDATE favorites SET rappel_le = NULL, rappel_chapitres = NULL
             WHERE user_id = ? AND manga_id = ? AND (rappel_le <=> ?) AND (rappel_chapitres <=> ?)`,
            [r.user_id, r.manga_id, r.rappel_le, r.rappel_chapitres]);
        if (!res.affectedRows) continue;
        await notifier(r.user_id, message(r));
        envoyes++;
    }
    return { envoyes };
}

/** Un passage 3 minutes après le démarrage, puis toutes les heures. */
function demarrer() {
    const tourner = () => passer().catch((e) => console.warn('[rappels] passage impossible :', e.message));
    setTimeout(tourner, 3 * 60 * 1000).unref();
    setInterval(tourner, UNE_HEURE).unref();
}

module.exports = { echu, message, passer, demarrer };
