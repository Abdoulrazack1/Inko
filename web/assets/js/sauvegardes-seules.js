// ============================================================
// sauvegardes-seules.js — les sauvegardes du téléphone sans PC (MBM-05)
// ------------------------------------------------------------
// Répond comme le hub à `/me/backups` : la carte « Sauvegardes automatiques »
// des réglages sert donc aux deux. Une copie par jour, si quelque chose a
// changé, et une avant chaque geste qui remplace la bibliothèque.
//
// Elles vivent dans IndexedDB, à part de la bibliothèque (localStorage) : un
// mauvais import, un retrait malheureux ou un magasin abîmé ne les touchent
// pas. Désinstaller l'app les efface : c'est l'export qui sort du téléphone.
//
// Chargé à la demande par moi-local.js.
// ============================================================
(function () {
    'use strict';
    const BASE = 'inko-sauvegardes', MAGASIN = 'copies', QUAND = 'inko_sauvegarde_quand', JOUR = 86400e3;
    const M = window.INKO_MOI_LOCAL, C = window.InkoCopie;
    // Ce qui n'est pas la bibliothèque reste comme aujourd'hui quand on revient en arrière.
    const GARDES = ['version', 'settings', 'profil', 'notifPrefs', 'notifications'];
    const refus = (status, m) => Object.assign(new Error(m), { status });

    /** Chaque profil du téléphone a ses propres copies. */
    function profil() {
        try { return Number(JSON.parse(localStorage.getItem('inko_lecteurs') || '{}').actuel) || 1; } catch (e) { return 1; }
    }

    function dans(mode, f) {
        return new Promise((ok, non) => {
            const q = indexedDB.open(BASE, 1);
            q.onupgradeneeded = () => { q.result.createObjectStore(MAGASIN, { keyPath: 'cle' }).createIndex('profil', 'profil'); };
            q.onerror = () => non(q.error);
            q.onsuccess = () => {
                const bd = q.result, t = bd.transaction(MAGASIN, mode), r = f(t.objectStore(MAGASIN));
                t.oncomplete = () => { bd.close(); ok(r && r.result); };
                t.onerror = t.onabort = () => { bd.close(); non(t.error || new Error('Sauvegarde refusée par l’appareil.')); };
            };
        });
    }
    const copies = async (p = profil()) => (await dans('readonly', (m) => m.index('profil').getAll(p))).sort((a, b) => b.at.localeCompare(a.at));

    /**
     * Ce qu'on garde, de la plus récente à la plus ancienne : les sept derniers
     * jours, puis une par semaine pendant un mois ; et les cinq dernières
     * prises avant un geste. Sans plafond, elles finiraient par remplir le téléphone.
     */
    function aRetirer(liste) {
        const jours = liste.filter((c) => !c.avant), gestes = liste.filter((c) => c.avant), semaines = new Set();
        const vieilles = jours.slice(7).filter((c) => {
            const s = Math.floor(new Date(c.at).getTime() / (7 * JOUR));
            if (semaines.has(s) || semaines.size >= 4) return true;
            semaines.add(s);
            return false;
        });
        return [...vieilles, ...gestes.slice(5)].map((c) => c.cle);
    }

    async function garder(avant) {
        const texte = JSON.stringify(M._etat()), p = profil(), at = new Date().toISOString();
        const file = `inko-${at.slice(0, 19).replace(/:/g, '-')}${avant ? '-' + avant : ''}.json`;
        await dans('readwrite', (m) => m.put({ cle: p + '|' + file, profil: p, file, at, avant: avant || null, size: texte.length, texte }));
        const trop = aRetirer(await copies(p));
        if (trop.length) await dans('readwrite', (m) => { trop.forEach((c) => m.delete(c)); });
        return file;
    }

    /** De elle-même, une fois par jour. Rien de neuf ou rien à garder : pas de copie. */
    async function passer() {
        const s = M._etat();
        localStorage.setItem(QUAND, String(Date.now() + JOUR));
        if (!s.favorites.length && !Object.keys(s.progress).length) return null;
        const [derniere] = await copies();
        return derniere && derniere.texte === JSON.stringify(s) ? null : garder();
    }

    async function ouvrir(file) {
        const c = await dans('readonly', (m) => m.get(profil() + '|' + file));
        if (!c) throw refus(404, 'Cette sauvegarde n’est plus sur cet appareil.');
        return { ...c, donnees: JSON.parse(c.texte) };
    }

    const lus = (d) => Object.values(d.readChapters || {}).reduce((n, l) => n + l.length, 0);
    const compter = (d) => ({ favorites: d.favorites.length, readChapters: lus(d), progress: Object.keys(d.progress || {}).length, ratings: Object.keys(d.ratings || {}).length, lists: (d.lists || []).length });
    /** Les séries de `a` que `b` ne suit pas. */
    const enPlus = (a, b) => { const la = new Set(b.favorites.map((f) => String(f.mangaId))); return a.favorites.filter((f) => !la.has(String(f.mangaId))); };
    const titres = (l) => l.slice(0, 5).map((f) => f.title || f.mangaId);

    /** Ce que la copie changerait, dans la forme que rend le hub. */
    function apercu(c) {
        const s = M._etat(), d = c.donnees, reviennent = enPlus(d, s), partent = enPlus(s, d);
        const ici = new Map(s.favorites.map((f) => [String(f.mangaId), f]));
        const statut = (e, f) => (e.library && e.library[f.mangaId] && e.library[f.mangaId].status) || f.status || null;
        const autres = d.favorites.filter((f) => { const x = ici.get(String(f.mangaId)); return x && (statut(s, x) !== statut(d, f) || (x.category || null) !== (f.category || null)); });
        return {
            createdAt: c.at, mine: compter(d), actuel: compter(s),
            retour: { favorites: reviennent.length, apercu: titres(reviennent), readChapters: Math.max(0, C.compter(s, C.fusionner(s, d)).readChapters) },
            depart: { favorites: partent.length, apercu: titres(partent), modifiees: autres.length },
        };
    }

    /** La bibliothèque redevient celle de ce jour. Tout, ou rien. */
    async function revenir(c) {
        const sauvegarde = await garder('retour'), s = M._etat(), avant = { ...s };
        for (const k of Object.keys(s)) if (!GARDES.includes(k)) s[k] = c.donnees[k] !== undefined ? c.donnees[k] : Array.isArray(s[k]) ? [] : {};
        if (!M._ecrire()) { Object.assign(s, avant); throw refus(507, 'Plus assez de place sur cet appareil. Rien n’a été changé.'); }
        return { ok: true, sauvegarde };
    }

    async function repondre(method, file, geste) {
        if (!file) {
            if (method === 'POST') return { ok: true, file: await garder() };
            return { surAppareil: true, encrypted: false, items: (await copies()).map(({ file: f, at, avant, size }) => ({ file: f, at, avant, size })) };
        }
        const c = await ouvrir(file);
        if (geste === 'preview') return apercu(c);
        if (geste === 'revenir') return revenir(c);
        if (geste === 'restore') return M.repondre('POST', '/me/import', { donnees: c.donnees, avant: 'restauration' });
        throw refus(404, 'Geste inconnu.');
    }

    /** Un profil retiré emporte ses copies. */
    const oublier = async (p) => { const l = await copies(p); await dans('readwrite', (m) => { l.forEach((c) => m.delete(c.cle)); }); };

    window.InkoSauvegardesSeules = { repondre, passer, garder, oublier, _aRetirer: aRetirer };
})();
