// @ts-check
// ============================================================
// derniers.js — ce qu'Inko savait la dernière fois (DL-10)
// ------------------------------------------------------------
// Dans l'application Android, tes données vivent sur le téléphone. Dans un
// navigateur, elles vivent sur le serveur : serveur éteint, les favoris, les
// notes, les listes et les statistiques disparaissaient de l'écran, alors que
// les gestes, eux, étaient déjà gardés pour plus tard (DAT-20).
//
// api.js range ici la dernière réponse de chaque lecture personnelle, une fois
// la page au repos, et la reprend quand le serveur ne répond pas. Les gestes
// encore en attente y sont appliqués : un favori ajouté dans le train se voit
// dans la bibliothèque, dans le train.
//
// Rangé par compte, sur l'appareil seulement, effacé à la déconnexion
// (`clearLocalUserData`). Ni jeton, ni clé, ni réglage de compte : la liste des
// lectures gardées est dans api.js.
// ============================================================
(function () {
    'use strict';
    const BASE = 'inko-derniers', TABLE = 'r';
    const GARDE = 60 * 86400000;    // deux mois sans revoir une page : oubliée
    const PLACES = 150;             // au-delà, les plus anciennes partent

    /** @type {Promise<IDBDatabase>|null} */
    let base = null;
    function ouvrir() {
        base = base || new Promise((ok, ko) => {
            const d = indexedDB.open(BASE, 1);
            d.onupgradeneeded = () => { d.result.createObjectStore(TABLE); };
            d.onsuccess = () => {
                // La déconnexion, depuis un autre onglet, doit pouvoir effacer.
                d.result.onversionchange = () => { d.result.close(); base = null; };
                ok(d.result);
            };
            d.onerror = () => { base = null; ko(d.error); };
        });
        return base;
    }
    const cle = (compte, chemin) => compte + '|' + chemin;

    /** @param {string|number} compte @param {string} chemin @param {any} d */
    async function garder(compte, chemin, d) {
        const t = (await ouvrir()).transaction(TABLE, 'readwrite').objectStore(TABLE);
        t.put({ le: Date.now(), d }, cle(compte, chemin));
    }

    /** Oublie les vieilles copies, puis les plus anciennes s'il y en a trop. */
    async function ranger() {
        const t = (await ouvrir()).transaction(TABLE, 'readwrite').objectStore(TABLE);
        /** @type {{ le: number, k: IDBValidKey }[]} */
        const vues = [];
        const d = t.openCursor();
        d.onsuccess = () => {
            const c = d.result;
            if (c) {
                if (Date.now() - c.value.le > GARDE) c.delete(); else vues.push({ le: c.value.le, k: c.primaryKey });
                c.continue();
                return;
            }
            vues.sort((a, b) => b.le - a.le).slice(PLACES).forEach((v) => t.delete(v.k));
        };
    }

    /**
     * La dernière réponse connue, gestes en attente compris ; null si cette
     * page n'a jamais été vue avec le serveur.
     * @param {string|number} compte @param {string} chemin @param {any[]} file
     * @returns {Promise<{ le: number, d: any }|null>}
     */
    async function reprendre(compte, chemin, file) {
        const t = (await ouvrir()).transaction(TABLE).objectStore(TABLE);
        const v = await new Promise((ok, ko) => {
            const d = t.get(cle(compte, chemin));
            d.onsuccess = () => ok(d.result); d.onerror = () => ko(d.error);
        });
        return v ? { le: v.le, d: appliquer(chemin, v.d, file) } : null;
    }

    const iso = (at) => new Date(at).toISOString();
    const fin = (chemin, i) => decodeURIComponent(chemin.split('?')[0].split('/')[i] || '');

    /**
     * Les gestes de la file, appliqués à une réponse gardée. Pure : ni réseau,
     * ni stockage, et la réponse d'origine n'est pas modifiée.
     * @param {string} chemin @param {any} d @param {any[]} file
     */
    function appliquer(chemin, d, file) {
        const [ou, requete] = chemin.split('?');
        if (ou === '/me/favorites' && Array.isArray(d)) return (file || []).reduce(favoris, d);
        if (ou === '/me/lists' && Array.isArray(d)) return (file || []).reduce(listes, d);
        if (ou === '/me/notes' && Array.isArray(d?.notes)) {
            const q = new URLSearchParams(requete || '');
            // Une page suivante ou une recherche : une note nouvelle n'y a pas sa place.
            const debut = !+(q.get('offset') || 0) && !q.get('q');
            return (file || []).reduce((r, e) => notes(r, e, q.get('manga'), debut), d);
        }
        return d;
    }

    function favoris(l, e) {
        if (e.method === 'POST' && e.path === '/me/favorites') {
            const id = String(e.body?.mangaId ?? '');
            return !id || l.some((f) => String(f.id) === id) ? l
                : [{ id, source: e.body.source || null, title: e.body.title || null, cover: e.body.cover || null, addedAt: iso(e.at) }, ...l];
        }
        if (!/^\/me\/favorites\//.test(e.path)) return l;
        const id = fin(e.path, 3);
        if (e.method === 'DELETE') return l.filter((f) => String(f.id) !== id);
        if (e.method === 'PUT' && /\/category$/.test(e.path)) return l.map((f) => (String(f.id) === id ? { ...f, category: e.body?.category ?? null } : f));
        return l;
    }

    function listes(l, e) {
        if (!/^\/me\/lists\/[^/]+\/items/.test(e.path)) return l;
        const liste = fin(e.path, 3);
        return l.map((x) => {
            if (String(x.id) !== liste) return x;
            const id = e.method === 'DELETE' ? fin(e.path, 5) : String(e.body?.mangaId ?? '');
            const items = (x.items || []).filter((it) => String(it.id) !== id);
            if (e.method === 'POST' && id) items.push({ id, source: e.body.source, title: e.body.title, cover: e.body.cover, addedAt: iso(e.at) });
            return { ...x, items, mangaIds: items.map((it) => it.id) };
        });
    }

    function notes(r, e, serie, debut) {
        if (e.method === 'POST' && e.path === '/me/notes') {
            if (!debut || (serie && serie !== String(e.body?.mangaId))) return r;
            // Son vrai numéro viendra du serveur ; celui-ci désigne sa place dans la file.
            return { ...r, total: (r.total || 0) + 1, notes: [{ pinned: false, ...e.body, id: 'attente-' + e.at, createdAt: iso(e.at) }, ...r.notes] };
        }
        if (!/^\/me\/notes\/[^/]+$/.test(e.path)) return r;
        const id = fin(e.path, 3);
        if (e.method === 'PUT') return { ...r, notes: r.notes.map((n) => (String(n.id) === id ? { ...n, ...e.body } : n)) };
        const reste = r.notes.filter((n) => String(n.id) !== id);
        return { ...r, notes: reste, total: Math.max(0, (r.total || 0) - (r.notes.length - reste.length)) };
    }

    window.MHDerniers = { garder, ranger, reprendre, appliquer };
}());
