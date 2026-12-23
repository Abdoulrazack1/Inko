// ============================================================
// images-vues.js — les images déjà vues sur cet appareil (DEC-12)
// ------------------------------------------------------------
// Pour retrouver une œuvre d'après une image, il faut se souvenir de celles
// qu'on a croisées : les planches ouvertes dans le lecteur et les couvertures
// de la bibliothèque. On ne garde d'elles qu'une vignette de 24 points de
// large, en gris (empreinte-image.js), jamais l'image.
//
// Tout reste dans ce navigateur. La lecture privée n'est pas retenue, chaque
// compte ne voit que ses planches, et la déconnexion efface tout.
// ============================================================
(function () {
    'use strict';
    if (window.MHImagesVues) return;

    const BASE = 'inko-images';
    const MAX_PLANCHES = 10000;

    let base = null;
    function ouvrir() {
        if (base) return base;
        base = new Promise((ok, non) => {
            const r = indexedDB.open(BASE, 1);
            r.onupgradeneeded = () => {
                r.result.createObjectStore('couvertures', { keyPath: 'url' });
                const p = r.result.createObjectStore('planches', { keyPath: 'cle' });
                p.createIndex('compte', 'compte');
                p.createIndex('le', 'le');
            };
            r.onsuccess = () => {
                // Un effacement demandé par un autre onglet ne doit pas attendre celui-ci.
                r.result.onversionchange = () => { r.result.close(); base = null; };
                ok(r.result);
            };
            r.onerror = () => { base = null; non(r.error); };
        });
        return base;
    }
    async function dans(nom, mode, f) {
        const db = await ouvrir();
        return new Promise((ok, non) => {
            const t = db.transaction(nom, mode);
            const r = f(t.objectStore(nom));
            t.oncomplete = () => ok(r && 'result' in r ? r.result : undefined);
            t.onerror = t.onabort = () => non(t.error);
        });
    }

    const compte = () => String(window.API?.user?.id ?? '');

    // ── Couvertures ──────────────────────────────────────────

    /** Les couvertures déjà lues : une table adresse → vignette (null : image illisible). */
    async function couvertures() {
        const t = new Map();
        for (const c of (await dans('couvertures', 'readonly', (s) => s.getAll())) || []) t.set(c.url, c.v ? { v: c.v, h: c.h } : null);
        return t;
    }
    const garderCouvertures = (liste) => dans('couvertures', 'readwrite', (s) => {
        liste.forEach(({ url, vignette }) => s.put({ url, v: vignette?.v || null, h: vignette?.h || 0 }));
    });

    // ── Planches ─────────────────────────────────────────────

    /** Les planches vues par ce compte, les plus récentes d'abord. */
    async function planches() {
        const p = await dans('planches', 'readonly', (s) => s.index('compte').getAll(compte()));
        return (p || []).sort((a, b) => b.le - a.le);
    }
    async function garderPlanches(liste) {
        await dans('planches', 'readwrite', (s) => { liste.forEach((p) => s.put(p)); });
        const n = await dans('planches', 'readonly', (s) => s.count());
        if (n <= MAX_PLANCHES) return;
        // Les plus anciennes laissent la place, un dixième d'un coup.
        let reste = n - Math.round(MAX_PLANCHES * 0.9);
        await dans('planches', 'readwrite', (s) => {
            const c = s.index('le').openCursor();
            c.onsuccess = () => { if (!c.result || reste-- <= 0) return; c.result.delete(); c.result.continue(); };
        });
    }

    /** Tout effacer : déconnexion, historique vidé. */
    async function effacer() {
        try { (await base)?.close(); } catch (e) { /* jamais ouverte */ }
        base = null;
        indexedDB.deleteDatabase(BASE);
    }

    // ── Dans le lecteur ──────────────────────────────────────

    const repos = (f) => (window.requestIdleCallback ? window.requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 300));

    /** Retient les planches que le lecteur affiche, dans ses temps morts. */
    function suivre(L) {
        const zone = document.getElementById('readerPagesArea');
        if (!zone || !('indexedDB' in window) || !window.MHEmpreinte) return;
        const faites = new Set(), file = [];
        let prevu = false, pretes = [];
        const vider = () => {
            const lot = pretes;
            pretes = [];
            if (lot.length) garderPlanches(lot).catch((e) => window.MH?.err?.('images-vues.js', e));
        };
        const suivante = () => {
            prevu = false;
            const x = file.shift();
            if (x) {
                const vignette = x.img.naturalWidth && window.MHEmpreinte.deImage(x.img);
                if (vignette) pretes.push({ ...x.fiche, ...vignette, le: Date.now() });
            }
            if (!file.length || pretes.length >= 8) vider();
            prevoir();
        };
        const prevoir = () => { if (!prevu && file.length) { prevu = true; repos(suivante); } };
        const noter = (img) => {
            const m = L.manga, c = L.currentChap;
            if (!m || !c || !img.classList?.contains('reader-page-img') || !img.dataset.idx || window.MH.isIncognito?.(m.id)) return;
            const source = window.API.sources.current, page = +img.dataset.idx + 1;   // une page seule ne porte que son rang
            const cle = [compte(), source, m.id, c.id, page].join('|');
            if (faites.has(cle)) return;
            faites.add(cle);
            file.push({ img, fiche: { cle, compte: compte(), source, mangaId: String(m.id), titre: m.title || '', cover: m.coverThumb || m.cover || null, chapitreId: String(c.id), chapitre: String(c.chapter ?? ''), page } });
            prevoir();
        };
        zone.addEventListener('load', (e) => noter(e.target), true);
        zone.querySelectorAll('.reader-page-img').forEach((img) => { if (img.complete && img.naturalWidth) noter(img); });
    }

    window.MHImagesVues = { couvertures, garderCouvertures, planches, garderPlanches, effacer, suivre };
})();
