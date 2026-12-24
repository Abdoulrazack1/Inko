// ============================================================
// lib/fermeture.js — une sauvegarde quand on quitte l'app de bureau (DAT-06)
// ------------------------------------------------------------
// La sauvegarde quotidienne part cinq minutes après le démarrage, puis toutes
// les 24 h. Sur un PC qu'on allume pour lire vingt minutes, ou qu'on éteint
// le soir, elle ne partait parfois jamais : l'audit le notait, « un PC éteint
// la nuit = pas de sauvegarde ».
//
// Quitter Inko (menu de la zone de notification) tue le serveur : sous
// Windows c'est un TerminateProcess, aucun code Node ne tourne à ce moment-là.
// Le lanceur Tauri appelle donc CE point d'entrée juste avant, et attend sa
// réponse. Il fait la sauvegarde du jour si elle n'existe pas encore — et
// seulement dans ce cas : quitter trois fois dans la journée n'empile pas
// trois fichiers.
//
// Réservé au lanceur : la requête doit venir de la machine elle-même ET
// porter le secret de CE lancement (INKO_LANCEMENT, DSK-12), qu'aucune page
// ni aucun autre programme ne connaît.
// ============================================================
'use strict';
const fs = require('fs');
const crypto = require('crypto');

function memeSecret(a, b) {
    const A = Buffer.from(String(a)), B = Buffer.from(String(b));
    return A.length === B.length && crypto.timingSafeEqual(A, B);
}

/** La sauvegarde quotidienne d'aujourd'hui existe-t-elle déjà ? */
function dejaFaiteAujourdhui(dossier, jour = new Date().toISOString().slice(0, 10)) {
    try { return fs.readdirSync(dossier).some(f => f === `inko-backup-${jour}.json` || f === `inko-backup-${jour}.json.enc`); }
    catch (e) { return false; }   // pas encore de dossier : aucune sauvegarde
}

/** @returns {Promise<{faite: boolean, raison?: string, fichier?: string}>} */
async function sauvegardeDuJour() {
    if (process.env.DISABLE_BACKUPS === '1') return { faite: false, raison: 'sauvegardes désactivées (DISABLE_BACKUPS=1)' };
    const backup = require('./backup');
    if (dejaFaiteAujourdhui(backup.BACKUP_DIR)) return { faite: false, raison: 'déjà faite aujourd’hui' };
    const r = await backup.runBackup();
    return { faite: true, fichier: require('path').basename(r.file) };
}

/** POST /api/app/avant-fermeture — appelé par le lanceur, jamais par une page. */
async function avantFermeture(req, res) {
    const secret = process.env.INKO_LANCEMENT;
    const fourni = req.get('X-Inko-Lancement') || '';
    if (!secret || !require('./reseau').estLocale(req) || !memeSecret(fourni, secret)) {
        return res.status(403).json({ error: 'Réservé au lanceur de l’application de bureau.' });
    }
    const moteur = require('./moteur-mihon').arreter().catch(() => {});   // SRC-13 : fermer sa base proprement
    try {
        const r = await sauvegardeDuJour();
        await moteur;
        if (r.faite) console.log(`[fermeture] sauvegarde avant de quitter : ${r.fichier}`);
        res.json(r);
    } catch (e) {
        // On quitte quand même : la refuser laisserait l'utilisateur sans
        // moyen de fermer l'app. L'échec est dit, au journal et au lanceur.
        console.error('[fermeture] sauvegarde impossible :', e.message);
        res.status(500).json({ faite: false, raison: e.message });
    }
}

module.exports = { avantFermeture, sauvegardeDuJour, dejaFaiteAujourdhui, memeSecret };
