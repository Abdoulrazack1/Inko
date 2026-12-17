// test/helpers/zip.js — fabrique un ZIP minimal pour les tests (FMT-02).
'use strict';

/** Un ZIP minimal : [nom, contenu, compressé ?]. */
function fabriquerZip(fichiers) {
    const zlib = require('zlib');
    const locaux = [], central = [];
    let decalage = 0;
    for (const [nom, contenu, comp] of fichiers) {
        const brut = Buffer.isBuffer(contenu) ? contenu : Buffer.from(contenu), donnees = comp ? zlib.deflateRawSync(brut) : brut, n = Buffer.from(nom);
        const l = Buffer.alloc(30);
        l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(comp ? 8 : 0, 8);
        l.writeUInt32LE(donnees.length, 18); l.writeUInt32LE(brut.length, 22); l.writeUInt16LE(n.length, 26);
        const c = Buffer.alloc(46);
        c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 6); c.writeUInt16LE(comp ? 8 : 0, 10);
        c.writeUInt32LE(donnees.length, 20); c.writeUInt32LE(brut.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(decalage, 42);
        locaux.push(l, n, donnees); central.push(c, n);
        decalage += 30 + n.length + donnees.length;
    }
    const rep = Buffer.concat(central), fin = Buffer.alloc(22);
    fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(fichiers.length, 8); fin.writeUInt16LE(fichiers.length, 10);
    fin.writeUInt32LE(rep.length, 12); fin.writeUInt32LE(decalage, 16);
    return Buffer.concat([...locaux, rep, fin]);
}

module.exports = { fabriquerZip };
