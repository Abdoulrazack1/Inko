// @ts-check
// ============================================================
// sources-livrees.js — Les sources livrées avec Inko restent à jour
// ------------------------------------------------------------
// L'app exécute une COPIE de chaque source officielle, comparée à
// `hashes.json` au démarrage (SEC-08). Deux cas légitimes la rendaient
// différente, et la source disparaissait alors sans un mot à l'écran :
//   - Inko est mis à jour : la référence change, l'ancienne copie reste ;
//   - une source est mise à jour depuis la page Sources : la copie devient
//     plus récente que la référence livrée avec l'app.
// Constaté sur une vraie installation : 5 sources sur 9, dont MangaDex.
//
// Donc : une copie périmée est remplacée par celle qui est livrée, et une
// mise à jour vérifiée est notée pour être reconnue ensuite.
// ============================================================
const fs     = require('fs');
const os     = require('os');
const path   = require('path');
const crypto = require('crypto');

const sha256 = (/** @type {Buffer} */ b) => crypto.createHash('sha256').update(b).digest('hex');
const empreinteDe = (/** @type {string} */ f) => { try { return sha256(fs.readFileSync(f)); } catch (e) { return null; } };
const lireJson = (/** @type {string} */ f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) || {}; } catch (e) { return {}; } };

/** Compare deux versions "x.y.z[-tag]" : > 0 si a est plus récente que b. */
function cmpVer(a, b) {
    const pa = String(a || '0').split(/[.\-]/);
    const pb = String(b || '0').split(/[.\-]/);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const ecart = (parseInt(pa[i], 10) || 0) - (parseInt(pb[i], 10) || 0);
        if (ecart) return ecart;
    }
    return 0;
}

// Hors du dossier de l'app, comme la liste des sources désinstallées : une
// mise à jour d'Inko n'y touche pas.
const fichier = () => path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'Inko', 'sources-mises-a-jour.json');

/** Note l'empreinte d'une source officielle mise à jour, une fois vérifiée. */
function noter(id, sha, version) {
    const tout = { ...lireJson(fichier()), [id]: { sha256: sha, version: String(version || '') } };
    try {
        fs.mkdirSync(path.dirname(fichier()), { recursive: true });
        fs.writeFileSync(fichier(), JSON.stringify(tout));
    } catch (e) { console.warn(`[ext] mise à jour de "${id}" non notée : ${/** @type {Error} */ (e).message}`); }
}

/** Cette copie est-elle une mise à jour déjà vérifiée ? */
function reconnue(id, sha) {
    const n = lireJson(fichier())[id];
    return !!(n && sha && n.sha256 === sha);
}

/**
 * Remplace les copies périmées par celles livrées avec l'app. Une copie plus
 * récente et reconnue reste en place ; l'ancienne est gardée à côté.
 * @param {string} livrees  dossier extensions-community/
 * @param {string} copies   dossier des sources exécutées
 * @returns {string[]} ids remplacés
 */
function rafraichir(livrees, copies) {
    const attendues = lireJson(path.join(livrees, 'hashes.json'));
    const versions = lireJson(path.join(livrees, 'versions.json'));
    const notees = lireJson(fichier());
    const remplacees = [];
    for (const [id, attendue] of Object.entries(attendues)) {
        const src = path.join(livrees, id, 'index.js');
        const dst = path.join(copies, id, 'index.js');
        const actuelle = empreinteDe(dst);
        if (!actuelle || actuelle === attendue) continue;
        if (reconnue(id, actuelle) && cmpVer(notees[id].version, versions[id]) > 0) continue;
        if (empreinteDe(src) !== attendue) continue;   // référence elle-même douteuse : on n'installe rien
        try {
            fs.copyFileSync(dst, path.join(copies, id, 'index.js.ancienne'));
            fs.copyFileSync(src, dst);
            remplacees.push(id);
        } catch (e) { console.warn(`[ext] mise à jour de "${id}" impossible : ${/** @type {Error} */ (e).message}`); }
    }
    if (remplacees.length) console.log(`[ext] ${remplacees.length} source(s) remplacée(s) par la version livrée : ${remplacees.join(', ')}`);
    return remplacees;
}

module.exports = { cmpVer, noter, reconnue, rafraichir };
