// lib/zip-lecture.js — lire UNE entrée d'un ZIP sur disque, sans dépendance (FMT-02)
// ------------------------------------------------------------
// Le dossier surveillé lit ComicInfo.xml d'un CBZ, la fiche d'un EPUB et la
// première planche pour la couverture. Inutile de charger l'archive entière :
// on lit le répertoire central à la fin du fichier, puis la seule entrée
// voulue. Tailles bornées : une archive piégée (« bombe ») ne passe pas.
'use strict';
const fs = require('fs');
const zlib = require('zlib');

const MAX_REPERTOIRE = 4 * 1024 * 1024;   // 4 Mo de répertoire central, ~40 000 entrées

/** Les entrées d'un ZIP : [{ nom, methode, compresse, taille, decalage }]. */
function entrees(chemin) {
    const fd = fs.openSync(chemin, 'r');
    try {
        const taille = fs.fstatSync(fd).size;
        const fin = Math.min(taille, 65557);
        const queue = Buffer.alloc(fin);
        fs.readSync(fd, queue, 0, fin, taille - fin);
        let i = queue.length - 22;
        while (i >= 0 && queue.readUInt32LE(i) !== 0x06054b50) i--;
        if (i < 0) throw new Error('ZIP illisible : fin d’archive absente');
        const n = queue.readUInt16LE(i + 10);
        const tailleRep = queue.readUInt32LE(i + 12);
        const debutRep = queue.readUInt32LE(i + 16);
        if (tailleRep > MAX_REPERTOIRE || debutRep + tailleRep > taille) throw new Error('ZIP illisible : répertoire hors limites');
        const rep = Buffer.alloc(tailleRep);
        fs.readSync(fd, rep, 0, tailleRep, debutRep);
        const out = [];
        let p = 0;
        for (let k = 0; k < n && p + 46 <= rep.length; k++) {
            if (rep.readUInt32LE(p) !== 0x02014b50) break;
            const lgNom = rep.readUInt16LE(p + 28), lgExtra = rep.readUInt16LE(p + 30), lgCom = rep.readUInt16LE(p + 32);
            out.push({
                nom: rep.toString('utf8', p + 46, p + 46 + lgNom),
                drapeaux: rep.readUInt16LE(p + 8),
                methode: rep.readUInt16LE(p + 10),
                compresse: rep.readUInt32LE(p + 20),
                taille: rep.readUInt32LE(p + 24),
                decalage: rep.readUInt32LE(p + 42),
            });
            p += 46 + lgNom + lgExtra + lgCom;
        }
        return out;
    } finally { fs.closeSync(fd); }
}

/** Le contenu d'une entrée, ou null si elle dépasse `max` octets ou n'est pas lisible. */
function lire(chemin, entree, max = 512 * 1024) {
    if (!entree || entree.taille > max || entree.compresse > max * 2 || (entree.drapeaux & 1)) return null;   // chiffrée : non
    const fd = fs.openSync(chemin, 'r');
    try {
        const tete = Buffer.alloc(30);
        fs.readSync(fd, tete, 0, 30, entree.decalage);
        if (tete.readUInt32LE(0) !== 0x04034b50) return null;
        const debut = entree.decalage + 30 + tete.readUInt16LE(26) + tete.readUInt16LE(28);
        const brut = Buffer.alloc(entree.compresse);
        fs.readSync(fd, brut, 0, entree.compresse, debut);
        if (entree.methode === 0) return brut;
        if (entree.methode === 8) return zlib.inflateRawSync(brut, { maxOutputLength: max });
        return null;
    } catch (e) { return null; } finally { fs.closeSync(fd); }
}

const IMAGE = /\.(jpe?g|png|webp|gif|avif)$/i;
const ecarte = (nom) => /(^|\/)(__MACOSX|\.)/.test(nom) || /thumbs\.db$/i.test(nom);
const naturel = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/** La première planche, dans l'ordre naturel des noms. */
function premiereImage(liste) {
    return liste.filter((e) => IMAGE.test(e.nom) && !ecarte(e.nom)).sort((a, b) => naturel(a.nom, b.nom))[0] || null;
}

module.exports = { entrees, lire, premiereImage, IMAGE, naturel };
