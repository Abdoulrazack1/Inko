// polices-perso.js — sa propre police dans le lecteur de romans (ROM-05)
//
// La police reste sur l'appareil, dans IndexedDB : un fichier de police pèse
// souvent plus que tous les réglages du compte réunis, et beaucoup ne
// peuvent pas être redistribuées. Une seule police à la fois : en importer
// une autre remplace la précédente.
//
// Elle est donnée au navigateur en octets (FontFace sur un ArrayBuffer) :
// aucune adresse à charger, donc rien à ouvrir dans la politique de sécurité.
(function () {
    'use strict';
    const BASE = 'inko-polices', TABLE = 'polices', CLE = 'lecteur';
    const FAMILLE = 'InkoPolicePerso';
    const MAX = 5 * 1024 * 1024;

    /** Le format d'après les premiers octets, ou null : l'extension seule ne prouve rien. */
    function format(octets) {
        const t = String.fromCharCode(...octets.slice(0, 4));
        if (t === 'wOFF') return 'woff';
        if (t === 'wOF2') return 'woff2';
        if (t === 'OTTO') return 'otf';
        if (t === 'true' || (octets[0] === 0 && octets[1] === 1 && octets[2] === 0 && octets[3] === 0)) return 'ttf';
        return null;
    }
    /** « OpenDyslexic-Regular.otf » → « OpenDyslexic Regular ». */
    function nomDe(fichier) {
        const n = String(fichier || '').replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim().slice(0, 40);
        return n || 'Ma police';
    }

    function base() {
        return new Promise((ok, ko) => {
            const r = indexedDB.open(BASE, 1);
            r.onupgradeneeded = () => r.result.createObjectStore(TABLE);
            r.onsuccess = () => ok(r.result);
            r.onerror = () => ko(r.error);
        });
    }
    async function geste(mode, fn) {
        const db = await base();
        try {
            return await new Promise((ok, ko) => {
                const t = db.transaction(TABLE, mode), req = fn(t.objectStore(TABLE));
                t.oncomplete = () => ok(req && req.result);
                t.onerror = () => ko(t.error);
            });
        } finally { db.close(); }
    }
    const lire = () => geste('readonly', (s) => s.get(CLE)).catch(() => null);

    let posee = null;
    async function poser(p) {
        if (posee) { document.fonts.delete(posee); posee = null; }
        if (!p) return false;
        const f = new window.FontFace(FAMILLE, p.donnees);
        await f.load();
        document.fonts.add(f);
        posee = f;
        return true;
    }

    /** Lit le fichier, vérifie qu'il s'agit bien d'une police, l'essaie, puis le garde. */
    async function importer(fichier) {
        if (!fichier) throw new Error('Aucun fichier choisi.');
        if (fichier.size > MAX) throw new Error('Ce fichier dépasse 5 Mo : choisissez une police plus légère.');
        const donnees = await fichier.arrayBuffer();
        if (!format(new Uint8Array(donnees))) throw new Error('Ce fichier n’est pas une police (TTF, OTF, WOFF ou WOFF2).');
        const p = { nom: nomDe(fichier.name), donnees };
        try { await poser(p); }
        catch (e) { throw new Error('Le navigateur ne sait pas lire cette police.'); }
        await geste('readwrite', (s) => s.put(p, CLE));
        return p.nom;
    }
    async function retirer() {
        await poser(null);
        await geste('readwrite', (s) => s.delete(CLE));
    }
    /** Remet la police gardée à disposition. Rend son nom, ou null s'il n'y en a pas. */
    async function charger() {
        const p = await lire();
        if (!p) return null;
        try { await poser(p); return p.nom; } catch (e) { return null; }
    }

    window.MHPolices = { FAMILLE, MAX, format, nomDe, importer, retirer, charger };
})();
