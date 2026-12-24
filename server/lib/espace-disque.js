// ============================================================
// lib/espace-disque.js — prévenir avant que le disque du hub soit plein (HUB-08)
// ------------------------------------------------------------
// Un disque plein ne prévient pas : la sauvegarde de la nuit échoue, un
// import s'arrête au milieu, la base refuse d'écrire, et l'on s'en aperçoit
// quand la progression d'hier a disparu. Les métriques (#264) disent ce que
// fait le hub, pas la place qui lui reste.
//
// Ce module mesure l'espace libre sous chaque dossier de données (base
// embarquée, sauvegardes, fichiers importés, journal) et :
//   · l'ajoute à la carte « Où sont mes données » des Paramètres ;
//   · prévient les administrateurs par une notification, au plus une fois
//     par jour tant que le disque reste sous le seuil.
//
// Seuil : moins de DISQUE_ALERTE_GO gigaoctets libres (2 par défaut) OU moins
// de DISQUE_ALERTE_POURCENT % du disque (5 par défaut). Les deux comptent :
// 2 Go, c'est confortable sur une clé de 16 Go et rien sur un NAS de 8 To.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');

const GO = 1024 ** 3;
const UNE_HEURE = 3600 * 1000;
const UN_JOUR = 24 * UNE_HEURE;

function seuil({ go: brutGo = process.env.DISQUE_ALERTE_GO, pourcent: brutPct = process.env.DISQUE_ALERTE_POURCENT } = {}) {
    const go = parseFloat(brutGo);
    const pct = parseFloat(brutPct);
    return {
        go: Number.isFinite(go) && go >= 0 ? go : 2,
        pourcent: Number.isFinite(pct) && pct >= 0 && pct < 100 ? pct : 5,
    };
}

/** Sous le seuil ? `libre` et `total` en octets. */
function enAlerte(libre, total, s = seuil()) {
    if (!(total > 0)) return false;
    return libre < s.go * GO || (libre / total) * 100 < s.pourcent;
}

// Un dossier pas encore créé se mesure sur son plus proche parent existant :
// c'est sur ce disque-là qu'il sera écrit.
function existant(chemin) {
    let c = path.resolve(chemin);
    while (!fs.existsSync(c)) {
        const p = path.dirname(c);
        if (p === c) return null;
        c = p;
    }
    return c;
}

/** { libre, total } en octets, ou null si le système ne sait pas répondre. */
async function mesurer(chemin) {
    const c = existant(chemin);
    if (!c) return null;
    try {
        const s = await fs.promises.statfs(c);
        return { libre: Number(s.bavail) * Number(s.bsize), total: Number(s.blocks) * Number(s.bsize) };
    } catch (e) { return null; }
}

/** Les dossiers de « Où sont mes données », chacun avec sa place libre. */
async function emplacements(lister = require('./emplacements').lister, s = seuil()) {
    const dossiers = lister();
    return Promise.all(dossiers.map(async (d) => {
        if (!d.chemin) return d;
        const m = await mesurer(d.chemin);
        return m ? { ...d, libre: m.libre, total: m.total, alerte: enAlerte(m.libre, m.total, s) } : d;
    }));
}

const CLE = 'disque_alerte_le';

/** Une notification aux administrateurs, au plus une fois par jour. Rend ce qui a été fait. */
async function surveiller(/** @type {any} */ { pool = require('../config/db').pool, notifier = require('./notify').createNotification, lister, maintenant = Date.now() } = {}) {
    const s = seuil();
    const bas = (await emplacements(lister, s)).filter((d) => d.alerte);
    if (!bas.length) return { alerte: false };
    let derniere = 0;
    try {
        const [[r]] = await pool.query('SELECT v FROM app_settings WHERE k = ?', [CLE]);
        derniere = r ? Number(r.v) || 0 : 0;
    } catch (e) { return { alerte: true, notifie: 0 }; }
    if (maintenant - derniere < UN_JOUR) return { alerte: true, notifie: 0 };
    const plusBas = bas.reduce((a, b) => (b.libre < a.libre ? b : a));
    const libreGo = (plusBas.libre / GO).toLocaleString('fr-FR', { maximumFractionDigits: 1 });
    const [admins] = await pool.query("SELECT id FROM users WHERE role = 'admin'");
    for (const a of admins) {
        await notifier(a.id, {
            type: 'disque_plein', groupKey: 'disque',
            title: 'Le disque du hub est presque plein',
            body: `Il reste ${libreGo} Go. Les sauvegardes et les imports risquent d'échouer : libère de la place ou déplace les fichiers importés.`,
            link: '/parametres.html#emplacementsCard',
        });
    }
    await pool.query('INSERT INTO app_settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [CLE, String(maintenant)]);
    return { alerte: true, notifie: admins.length };
}

/** Un passage 2 minutes après le démarrage, puis toutes les heures. */
function demarrer() {
    const passer = () => surveiller().catch((e) => console.warn('[disque] vérification impossible :', e.message));
    setTimeout(passer, 2 * 60 * 1000).unref();
    setInterval(passer, UNE_HEURE).unref();
}

module.exports = { seuil, enAlerte, mesurer, emplacements, surveiller, demarrer, GO, CLE };
