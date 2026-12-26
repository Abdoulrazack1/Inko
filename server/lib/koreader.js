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
// Les conversions de position servent aussi au téléphone sans PC : elles sont
// dans web/assets/js/koreader-regles.js, un seul exemplaire.
//
// Fonctions pures (sauf `md5Partiel`, qui lit le fichier) : testées par
// server/test/koreader.test.js.
// ============================================================
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const { docValide, nomSeul, echantillons, versKoreader, depuisKoreader } = require('./du-site')('assets/js/koreader-regles.js');

const md5 = (v) => crypto.createHash('md5').update(v).digest('hex');

/** L'empreinte partielle de KOReader (frontend/util.lua, partialMD5). */
function md5Partiel(chemin) {
    const h = crypto.createHash('md5');
    const fd = fs.openSync(chemin, 'r');
    try {
        const buf = Buffer.alloc(1024);
        for (const pos of echantillons(fs.fstatSync(fd).size)) {
            const lu = fs.readSync(fd, buf, 0, 1024, pos);
            if (lu <= 0) break;
            h.update(buf.subarray(0, lu));
        }
    } finally { fs.closeSync(fd); }
    return h.digest('hex');
}

/** Le MD5 du nom de fichier (méthode « nom de fichier » de KOReader). */
const md5Nom = (nom) => md5(nomSeul(nom));

module.exports = { md5, md5Partiel, md5Nom, docValide, versKoreader, depuisKoreader };
