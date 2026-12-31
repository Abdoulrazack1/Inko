// gz.js — ouvrir un .gz partout, Android 8 compris (C51)
//
// `DecompressionStream` date de Chrome 80 ; le moteur livré avec Android 8
// s'arrête bien avant. JSZip, déjà là pour les EPUB, sait dégonfler les mêmes
// données : il suffit de les lui présenter dans une archive ZIP d'un fichier.
(function () {
    'use strict';

    /** Où commencent les données compressées, après l'en-tête du .gz (RFC 1952). */
    function debutDes(o) {
        const drapeaux = o[3];
        let i = 10;
        const chaine = () => { while (i < o.length && o[i]) i++; i++; };
        if (drapeaux & 4) i += 2 + (o[i] | (o[i + 1] << 8));
        if (drapeaux & 8) chaine();    // nom du fichier
        if (drapeaux & 16) chaine();   // commentaire
        if (drapeaux & 2) i += 2;
        return i;
    }

    /** Une archive ZIP d'un seul fichier, « f », autour de données déjà compressées. */
    function enZip(o) {
        const debut = debutDes(o), corps = o.subarray(debut, o.length - 8), fin = new DataView(o.buffer, o.byteOffset + o.length - 8, 8);
        const zip = new Uint8Array(31 + corps.length + 47 + 22), v = new DataView(zip.buffer);
        const commun = (p) => {   // version, drapeaux, méthode, date, empreinte, tailles, nom
            v.setUint16(p, 20, true); v.setUint16(p + 4, 8, true);
            v.setUint32(p + 10, fin.getUint32(0, true), true);
            v.setUint32(p + 14, corps.length, true); v.setUint32(p + 18, fin.getUint32(4, true), true);
            v.setUint16(p + 22, 1, true);
        };
        v.setUint32(0, 0x04034b50, true); commun(4); zip[30] = 102;
        zip.set(corps, 31);
        const table = 31 + corps.length, bout = table + 47;
        v.setUint32(table, 0x02014b50, true); v.setUint16(table + 4, 20, true); commun(table + 6); zip[table + 46] = 102;
        v.setUint32(bout, 0x06054b50, true); v.setUint16(bout + 8, 1, true); v.setUint16(bout + 10, 1, true);
        v.setUint32(bout + 12, 47, true); v.setUint32(bout + 16, table, true);
        return zip;
    }

    /** @param {Uint8Array} octets un .gz @returns {Promise<Uint8Array>} */
    async function ouvrir(octets) {
        if (window.DecompressionStream) {
            const flux = new Blob([/** @type {BlobPart} */ (octets)]).stream().pipeThrough(new window.DecompressionStream('gzip'));
            return new Uint8Array(await new Response(flux).arrayBuffer());
        }
        if (octets.length < 18) throw new Error('Fichier abîmé ou incomplet');
        if (!window.JSZip) await window.MH.charger('assets/vendor/jszip.min.js');
        return (await window.JSZip.loadAsync(enZip(octets))).file('f').async('uint8array');
    }

    window.MHGz = { ouvrir };
})();
