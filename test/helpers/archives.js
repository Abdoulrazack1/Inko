// ============================================================
// test/helpers/archives.js — archives de test fabriquées à la volée (FMT-01)
// ------------------------------------------------------------
// Un RAR 4 « stocké » (sans compression) et un TAR ustar s'écrivent en quelques
// lignes, avec de vraies images PNG. Le 7z est trop complexe pour ça : il est
// rangé tout fait dans test/fixtures/archives/essai.cb7 (mêmes planches).
// ============================================================
'use strict';

const zlib = require('zlib');

/** Une image PNG unie de 8×8. */
function png([r, v, b]) {
    const ligne = Buffer.concat([Buffer.from([0]), Buffer.from(Array(8).fill([r, v, b]).flat())]);
    const brut = Buffer.concat(Array(8).fill(ligne));
    const bloc = (type, data) => {
        const t = Buffer.from(type, 'ascii');
        const lg = Buffer.alloc(4); lg.writeUInt32BE(data.length);
        const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(Buffer.concat([t, data])) >>> 0);
        return Buffer.concat([lg, t, data, crc]);
    };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(8, 0); ihdr.writeUInt32BE(8, 4); ihdr.set([8, 2, 0, 0, 0], 8);
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        bloc('IHDR', ihdr), bloc('IDAT', zlib.deflateSync(brut)), bloc('IEND', Buffer.alloc(0))]);
}

/** Archive RAR 4, méthode « stocké ». `fichiers` : [[chemin, Buffer]]. */
function rar4(fichiers) {
    const entete = (type, drapeaux, corps) => {
        const h = Buffer.alloc(5); h.writeUInt8(type, 0); h.writeUInt16LE(drapeaux, 1); h.writeUInt16LE(7 + corps.length, 3);
        const tout = Buffer.concat([h, corps]);
        const crc = Buffer.alloc(2); crc.writeUInt16LE(zlib.crc32(tout) & 0xffff);
        return Buffer.concat([crc, tout]);
    };
    const parts = [Buffer.from('Rar!\x1a\x07\x00', 'latin1'), entete(0x73, 0, Buffer.alloc(6))];
    for (const [chemin, data] of fichiers) {
        const nom = Buffer.from(chemin.replace(/\//g, '\\'), 'utf8');
        const c = Buffer.alloc(25);
        c.writeUInt32LE(data.length, 0); c.writeUInt32LE(data.length, 4); c.writeUInt8(2, 8);
        c.writeUInt32LE(zlib.crc32(data) >>> 0, 9); c.writeUInt32LE(0x5A210000, 13);
        c.writeUInt8(20, 17); c.writeUInt8(0x30, 18); c.writeUInt16LE(nom.length, 19); c.writeUInt32LE(0x20, 21);
        parts.push(entete(0x74, 0x8000, Buffer.concat([c, nom])), data);
    }
    parts.push(entete(0x7b, 0x4000, Buffer.alloc(0)));
    return Buffer.concat(parts);
}

/** Archive TAR ustar. */
function tar(fichiers) {
    const parts = [];
    for (const [chemin, data] of fichiers) {
        const h = Buffer.alloc(512);
        h.write(chemin, 0, 100, 'utf8');
        h.write('0000644\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116);
        h.write(data.length.toString(8).padStart(11, '0') + '\0', 124);
        h.write('15000000000\0', 136); h.write('        ', 148); h.write('0', 156);
        h.write('ustar\0', 257); h.write('00', 263);
        let somme = 0; for (const o of h) somme += o;
        h.write(somme.toString(8).padStart(6, '0') + '\0 ', 148);
        parts.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512));
    }
    parts.push(Buffer.alloc(1024));
    return Buffer.concat(parts);
}

const comicInfo = (serie) => Buffer.from(`<?xml version="1.0"?><ComicInfo><Series>${serie}</Series><Number>1</Number><Writer>Autrice Essai</Writer><Genre>Test</Genre></ComicInfo>`);

/** Les planches d'essai, volontairement dans le désordre et avec un parasite. */
function planches(serie = 'Essai') {
    return [
        ['Tome 1/10.png', png([0, 0, 255])],
        ['Tome 1/2.png', png([0, 255, 0])],
        ['Tome 1/1.png', png([255, 0, 0])],
        ['ComicInfo.xml', comicInfo(serie)],
        ['__MACOSX/._1.png', Buffer.from('x')],
        ['Thumbs.db', Buffer.from('x')],
    ];
}

module.exports = { png, rar4, tar, planches };
