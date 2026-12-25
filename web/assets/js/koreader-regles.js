/* global module */
// ============================================================
// koreader-regles.js — les positions et les empreintes de KOReader (INT-02)
// ------------------------------------------------------------
// Un seul exemplaire pour le hub, qui sert de serveur de synchronisation
// (server/lib/koreader.js), et pour le téléphone sans PC, qui en interroge un
// (koreader-seul.js). Fonctions pures.
//
// Les positions n'ont pas la même forme des deux côtés :
//   · KOReader, livre « en flux » (EPUB) : un XPointer, « /body/DocFragment[N]/… »,
//     où N (compté à partir de 1) est le fichier du livre — le chapitre ;
//   · KOReader, livre « paginé » (CBZ, PDF) : le numéro de page, à partir de 1 ;
//   · Inko : { mode:'epub', chapter } ou { mode:'page', page }, à partir de 0.
// La conversion se fait au chapitre près pour l'EPUB : Inko ne garde pas de
// position plus fine, et c'est ce que KOReader sait rouvrir sans ambiguïté.
// ============================================================
(function (fabrique) {
    const api = fabrique();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else window.InkoKoreader = api;
})(() => {
    'use strict';

    const docValide = (d) => /^[a-f0-9]{32}$/i.test(String(d || ''));
    const nomSeul = (nom) => String(nom || '').split(/[\\/]/).pop();

    /** Où KOReader prélève ses échantillons de 1 Ko (frontend/util.lua, partialMD5). */
    function echantillons(taille) {
        const ou = [];
        for (let i = -1; i <= 10; i++) {
            // lshift(1024, 2*i) en LuaJIT : pour i = -1, le décalage -2 est
            // ramené à 30 (modulo 32) et le résultat tronqué à 32 bits : 0.
            const pos = i < 0 ? 0 : 1024 * Math.pow(4, i);
            if (pos >= taille) break;   // KOReader s'arrête au premier échantillon vide
            ou.push(pos);
        }
        return ou;
    }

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

    // ── MD5 (RFC 1321) ─────────────────────────────────────────
    // Le navigateur ne le propose pas : il n'est plus sûr pour une signature.
    // Ici il ne protège rien, c'est le nom que KOReader donne à un livre.
    const TOURS = [[7, 12, 17, 22], [5, 9, 14, 20], [4, 11, 16, 23], [6, 10, 15, 21]];
    const SINUS = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0);
    /** @param {Uint8Array} octets */
    function md5Octets(octets) {
        const n = octets.length, bloc = new Uint8Array(((n + 8 >> 6) + 1) * 64), vue = new DataView(bloc.buffer);
        bloc.set(octets);
        bloc[n] = 0x80;
        vue.setUint32(bloc.length - 8, n * 8 >>> 0, true);
        vue.setUint32(bloc.length - 4, Math.floor(n / 536870912), true);
        let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
        for (let debut = 0; debut < bloc.length; debut += 64) {
            let [a, b, c, d] = [a0, b0, c0, d0];
            for (let i = 0; i < 64; i++) {
                const t = i >> 4;
                const f = t === 0 ? (b & c) | (~b & d) : t === 1 ? (d & b) | (~d & c) : t === 2 ? b ^ c ^ d : c ^ (b | ~d);
                const mot = t === 0 ? i : t === 1 ? (5 * i + 1) % 16 : t === 2 ? (3 * i + 5) % 16 : (7 * i) % 16;
                const x = (a + f + SINUS[i] + vue.getUint32(debut + mot * 4, true)) | 0, s = TOURS[t][i % 4];
                [a, d, c, b] = [d, c, b, (b + (x << s | x >>> 32 - s)) | 0];
            }
            a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
        }
        const sortie = new DataView(new ArrayBuffer(16));
        [a0, b0, c0, d0].forEach((v, i) => sortie.setInt32(i * 4, v, true));
        return Array.from(new Uint8Array(sortie.buffer), (o) => o.toString(16).padStart(2, '0')).join('');
    }
    const md5Texte = (texte) => md5Octets(new TextEncoder().encode(String(texte)));

    return { docValide, nomSeul, echantillons, versKoreader, depuisKoreader, md5Octets, md5Texte };
});
