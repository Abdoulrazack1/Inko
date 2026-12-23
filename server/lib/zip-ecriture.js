// lib/zip-ecriture.js — écrire un ZIP au fil de l'eau, sans dépendance (INT-01)
// ------------------------------------------------------------
// Un chapitre part vers une liseuse sous forme de CBZ. Les planches arrivent
// une par une de la source : chacune est écrite dès qu'elle est là, et la
// liseuse voit son téléchargement avancer. Rien n'est gardé en entier.
//
// Les planches sont rangées sans compression : un JPEG ne se compresse plus.
'use strict';
const zlib = require('zlib');
const { once } = require('events');

/** Écrit et attend que la connexion suive ; lève si elle a été coupée. */
async function pousser(flux, octets) {
    if (flux.destroyed) throw new Error('connexion fermée');
    if (flux.write(octets)) return;
    await Promise.race([once(flux, 'drain'), once(flux, 'close').then(() => { throw new Error('connexion fermée'); })]);
}

/** @param {import('stream').Writable} flux */
function zipVers(flux) {
    const repertoire = [];
    let decalage = 0;
    return {
        /** Ajoute une entrée. `comprimer` : pour du texte, pas pour une image. */
        async ajouter(nom, contenu, { comprimer = false } = {}) {
            const n = Buffer.from(nom, 'utf8'), brut = Buffer.isBuffer(contenu) ? contenu : Buffer.from(String(contenu), 'utf8');
            const donnees = comprimer ? zlib.deflateRawSync(brut) : brut;
            const commun = Buffer.alloc(26);
            commun.writeUInt16LE(20, 0);
            commun.writeUInt16LE(0x0800, 2);                 // les noms sont en UTF-8
            commun.writeUInt16LE(comprimer ? 8 : 0, 4);
            commun.writeUInt16LE(0x21, 8);                   // 1er janvier 1980 : la même archive, octet pour octet
            commun.writeUInt32LE(zlib.crc32(brut) >>> 0, 10);
            commun.writeUInt32LE(donnees.length, 14);
            commun.writeUInt32LE(brut.length, 18);
            commun.writeUInt16LE(n.length, 22);
            const position = Buffer.alloc(14);
            position.writeUInt32LE(decalage, 10);
            repertoire.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), commun, position, n]));
            await pousser(flux, Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), commun, n]));
            await pousser(flux, donnees);
            decalage += 30 + n.length + donnees.length;
        },
        /** Écrit le répertoire et termine le flux. */
        async finir() {
            const rep = Buffer.concat(repertoire), fin = Buffer.alloc(22);
            fin.writeUInt32LE(0x06054b50, 0);
            fin.writeUInt16LE(repertoire.length, 8);
            fin.writeUInt16LE(repertoire.length, 10);
            fin.writeUInt32LE(rep.length, 12);
            fin.writeUInt32LE(decalage, 16);
            await pousser(flux, rep);
            flux.end(fin);
        },
    };
}

/** Une archive entière en mémoire. `entrees` : [[nom, contenu, { comprimer }]]. */
async function zipEntier(entrees) {
    const { PassThrough } = require('stream');
    const flux = new PassThrough({ highWaterMark: 1 << 30 });
    const z = zipVers(flux);
    for (const [nom, contenu, options] of entrees) await z.ajouter(nom, contenu, options);
    await z.finir();
    const morceaux = [];
    for await (const m of flux) morceaux.push(m);
    return Buffer.concat(morceaux);
}

module.exports = { zipVers, zipEntier };
