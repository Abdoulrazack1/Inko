// Des livres audio d'essai, fabriqués octet par octet (FMT-08) : un vrai MP3
// de silence, que le navigateur sait jouer, et l'ossature d'un M4B, que
// l'analyse sait lire. Aucun fichier binaire à garder dans le dépôt.
'use strict';

const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; };

// ── MP3 ──────────────────────────────────────────────────────
const TRAME = Buffer.alloc(104);                 // MPEG 1 couche III, 32 kbit/s, 44,1 kHz, mono
TRAME.set([0xFF, 0xFB, 0x10, 0xC0]);
const PAR_TRAME = 1152 / 44100;

/** Un cadre ID3v2.3. */
function cadre(id, corps) { return Buffer.concat([Buffer.from(id, 'latin1'), u32(corps.length), Buffer.alloc(2), corps]); }
/** Du texte en UTF-16, avec sa marque. */
const utf16 = (t) => Buffer.concat([Buffer.from([1, 0xFF, 0xFE]), Buffer.from(t, 'utf16le')]);
const texte = (id, t) => cadre(id, utf16(t));
const synchro = (n) => Buffer.from([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);

/**
 * @param {{ secondes?: number, textes?: Record<string, string>, chapitres?: [number, string][], image?: Buffer|null }} o
 *   chapitres : [début en secondes, titre]
 */
function mp3({ secondes = 10, textes = {}, chapitres = [], image = null } = {}) {
    const cadres = Object.entries(textes).map(([id, t]) => texte(id, t));
    chapitres.forEach(([debut, titre], i) => {
        const fin = chapitres[i + 1] ? chapitres[i + 1][0] : secondes;
        cadres.push(cadre('CHAP', Buffer.concat([Buffer.from(`ch${i}\0`), u32(debut * 1000), u32(fin * 1000), u32(0xFFFFFFFF), u32(0xFFFFFFFF), texte('TIT2', titre)])));
    });
    if (image) cadres.push(cadre('APIC', Buffer.concat([Buffer.from('\0image/png\0\x03\0', 'latin1'), image])));
    const corps = Buffer.concat(cadres);
    const son = Buffer.concat(Array.from({ length: Math.round(secondes / PAR_TRAME) }, () => TRAME));
    return cadres.length ? Buffer.concat([Buffer.from('ID3\x03\0\0', 'latin1'), synchro(corps.length), corps, son]) : son;
}

// ── MP4 ──────────────────────────────────────────────────────
const boite = (type, ...corps) => { const c = Buffer.concat(corps); return Buffer.concat([u32(c.length + 8), Buffer.from(type, 'latin1'), c]); };
const pleine = (type, ...corps) => boite(type, Buffer.alloc(4), ...corps);
const etiquette = (type, genre, valeur) => boite(type, boite('data', u32(genre), u32(0), valeur));

/**
 * @param {{ duree?: number, textes?: Record<string, string>, libres?: Record<string, string>, chapitres?: [number, string][], nero?: boolean, image?: Buffer|null }} o
 *   nero : les chapitres dans la boîte `chpl`, sinon dans une piste de texte
 */
function m4b({ duree = 60, textes = {}, libres = {}, chapitres = [], nero = false, image = null } = {}) {
    const ftyp = boite('ftyp', Buffer.from('M4B \0\0\0\0M4B isom', 'latin1'));
    const titres = chapitres.map(([, t]) => { const b = Buffer.from(t, 'utf8'); return Buffer.concat([u16(b.length), b]); });
    const mdat = boite('mdat', Buffer.alloc(32), ...titres);
    const udta = [];
    if (nero) {
        udta.push(boite('chpl', Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, chapitres.length]),
            ...chapitres.map(([d, t]) => { const b = Buffer.from(t, 'utf8'); return Buffer.concat([u64(d * 1e7), Buffer.from([b.length]), b]); })));
    }
    const ilst = boite('ilst',
        ...Object.entries(textes).map(([type, t]) => etiquette(type, 1, Buffer.from(t, 'utf8'))),
        ...Object.entries(libres).map(([nom, t]) => boite('----', pleine('mean', Buffer.from('com.apple.iTunes')), pleine('name', Buffer.from(nom)), boite('data', u32(1), u32(0), Buffer.from(t, 'utf8')))),
        ...(image ? [etiquette('covr', 14, image)] : []));
    udta.push(pleine('meta', pleine('hdlr', Buffer.alloc(21)), ilst));

    const piste = (id, ...reste) => boite('trak', pleine('tkhd', Buffer.alloc(8), u32(id), Buffer.alloc(60)), ...reste);
    const pistes = [piste(1, ...(chapitres.length && !nero ? [boite('tref', boite('chap', u32(2)))] : []))];
    if (chapitres.length && !nero) {
        const pas = chapitres.map(([d], i) => (chapitres[i + 1] ? chapitres[i + 1][0] : duree) - d);
        pistes.push(piste(2, boite('mdia', pleine('mdhd', Buffer.alloc(8), u32(1000), u32(duree * 1000), Buffer.alloc(4)), boite('minf', boite('stbl',
            pleine('stts', u32(pas.length), ...pas.map((p) => Buffer.concat([u32(1), u32(p * 1000)]))),
            pleine('stsz', u32(0), u32(titres.length), ...titres.map((t) => u32(t.length))),
            pleine('stsc', u32(1), u32(1), u32(titres.length), u32(1)),
            pleine('stco', u32(1), u32(ftyp.length + 8 + 32)))))));
    }
    return Buffer.concat([ftyp, mdat, boite('moov', pleine('mvhd', Buffer.alloc(8), u32(1000), u32(duree * 1000), Buffer.alloc(80)), ...pistes, boite('udta', ...udta))]);
}

/** Une image PNG assez grande pour passer pour une couverture. */
const IMAGE = Buffer.concat([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), Buffer.alloc(64)]);

module.exports = { mp3, m4b, IMAGE };
