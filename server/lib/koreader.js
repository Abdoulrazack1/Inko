// ============================================================
// koreader.js — INT-02 : parler la synchronisation de KOReader
// ------------------------------------------------------------
// KOReader garde la position de lecture sur un « serveur de synchronisation »
// (protocole kosync). Chaque livre y est désigné par une empreinte calculée
// SUR LA LISEUSE, sans rien demander au serveur :
//   · par défaut, un MD5 « partiel » : jusqu'à douze échantillons de 1 Ko,
//     au début du fichier puis à 1 Ko, 4 Ko, 16 Ko… (puissances de 4) ;
//   · ou, au choix de l'utilisateur, le MD5 du NOM du fichier.
// Inko calcule les mêmes empreintes pour les fichiers importés : c'est ce qui
// relie une position venue de la liseuse à un fichier d'Inko, et inversement.
//
// Les positions n'ont pas la même forme des deux côtés :
//   · KOReader, livre « en flux » (EPUB) : un XPointer, « /body/DocFragment[N]/… »,
//     où N (compté à partir de 1) est le fichier du livre — le chapitre ;
//   · KOReader, livre « paginé » (CBZ, PDF) : le numéro de page, à partir de 1 ;
//   · Inko : { mode:'epub', chapter } ou { mode:'page', page }, à partir de 0.
// La conversion se fait au chapitre près pour l'EPUB : Inko ne garde pas de
// position plus fine, et c'est ce que KOReader sait rouvrir sans ambiguïté.
//
// Fonctions pures (sauf `md5Partiel`, qui lit le fichier) : testées par
// server/test/koreader.test.js.
// ============================================================
'use strict';
const crypto = require('crypto');
const fs = require('fs');

const md5 = (v) => crypto.createHash('md5').update(v).digest('hex');

/** L'empreinte partielle de KOReader (frontend/util.lua, partialMD5). */
function md5Partiel(chemin) {
    const h = crypto.createHash('md5');
    const fd = fs.openSync(chemin, 'r');
    try {
        const taille = fs.fstatSync(fd).size;
        const buf = Buffer.alloc(1024);
        for (let i = -1; i <= 10; i++) {
            // lshift(1024, 2*i) en LuaJIT : pour i = -1, le décalage -2 est
            // ramené à 30 (modulo 32) et le résultat tronqué à 32 bits : 0.
            const pos = i < 0 ? 0 : 1024 * Math.pow(4, i);
            if (pos >= taille) break;   // KOReader s'arrête au premier échantillon vide
            const lu = fs.readSync(fd, buf, 0, 1024, pos);
            if (lu <= 0) break;
            h.update(buf.subarray(0, lu));
        }
    } finally { fs.closeSync(fd); }
    return h.digest('hex');
}

/** Le MD5 du nom de fichier (méthode « nom de fichier » de KOReader). */
const md5Nom = (nom) => md5(String(nom || '').split(/[\\/]/).pop());

const docValide = (d) => /^[a-f0-9]{32}$/i.test(String(d || ''));

/**
 * Une position d'Inko vers KOReader. `total` (nombre de chapitres ou de pages)
 * donne le pourcentage, que KOReader compare au sien pour savoir s'il recule.
 * Renvoie null si la position est inutilisable.
 */
function versKoreader(pos) {
    if (!pos || typeof pos !== 'object') return null;
    const total = Number(pos.total) > 0 ? Number(pos.total) : 0;
    if (pos.mode === 'epub' && Number.isInteger(pos.chapter) && pos.chapter >= 0) {
        return { progress: `/body/DocFragment[${pos.chapter + 1}]/body`, percentage: total ? Math.min(1, pos.chapter / total) : 0 };
    }
    if (pos.mode === 'page' && Number.isInteger(pos.page) && pos.page >= 0) {
        return { progress: String(pos.page + 1), percentage: total ? Math.min(1, (pos.page + 1) / total) : 0 };
    }
    return null;
}

/** Une position de KOReader vers Inko, selon le type du fichier. */
function depuisKoreader(progress, type) {
    const p = String(progress || '');
    if (type === 'epub') {
        const m = /^\/body\/DocFragment\[(\d{1,5})\]/.exec(p);
        return m && +m[1] >= 1 ? { mode: 'epub', chapter: +m[1] - 1 } : null;
    }
    if (type === 'cbz' || type === 'pdf') {
        return /^\d{1,6}$/.test(p) && +p >= 1 ? { mode: 'page', page: +p - 1 } : null;
    }
    return null;
}

module.exports = { md5, md5Partiel, md5Nom, docValide, versKoreader, depuisKoreader };
