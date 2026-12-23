// ============================================================
// positions-fichiers.js — où l'on en est dans ses propres fichiers
// ------------------------------------------------------------
// Audit MD2 : le fichier importé vit sur le hub, mais la position restait sur
// l'appareil. Reprendre le même EPUB ailleurs repartait de zéro. Les positions
// voyagent donc avec les réglages du compte (`localReaderProgress`), et la plus
// récente gagne (champ `at`).
//
// Servi au lecteur de fichiers et à l'écoute des livres audio (FMT-08). Ne
// dépend pas de global.js, que le lecteur ne charge pas.
// ============================================================
(function () {
    'use strict';
    const CLE = 'inko_lr_progress_v1';
    const MAX = 100;        // les cent fichiers les plus récents : le réglage reste petit
    const ATTENTE = 1200;   // tourner dix pages n'envoie qu'une fois
    let minuterie = null;
    const connecte = () => Boolean(window.API?.isLoggedIn?.());
    const signaler = (e) => window.MH?.err?.('positions-fichiers.js', e);

    function toutes() { try { return JSON.parse(localStorage.getItem(CLE) || '{}') || {}; } catch (e) { return {}; } }
    const lire = (id) => (id && Object.hasOwn(toutes(), id) ? toutes()[id] : null);
    // Table reconstruite (Map) : aucune écriture par une clé venue de l'adresse.
    function ecrire(id, p) {
        const t = new Map(Object.entries(toutes()));
        t.set(String(id), p);
        try { localStorage.setItem(CLE, JSON.stringify(Object.fromEntries(t))); } catch (e) { signaler(e); }
    }

    /** Envoie au hub ce qui est noté ici. Sans réseau, saveSettings le garde pour plus tard. */
    function envoyer() {
        clearTimeout(minuterie);
        if (!connecte()) return;
        const recentes = Object.entries(toutes()).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, MAX);
        window.API.me.saveSettings({ localReaderProgress: Object.fromEntries(recentes) }).catch(signaler);
    }
    /** Note une position. `envoi: false` : sur l'appareil seulement, l'appelant enverra. */
    function garder(id, position, { envoi = true } = {}) {
        if (!id) return;
        ecrire(id, { at: Date.now(), ...position });
        if (!envoi) return;
        clearTimeout(minuterie);
        minuterie = setTimeout(envoyer, ATTENTE);
    }
    /** Prend sur le hub les positions plus récentes que les nôtres. */
    async function recevoir() {
        if (!connecte()) return;
        try {
            const distantes = (await window.API.me.settings())?.localReaderProgress;
            if (!distantes || typeof distantes !== 'object' || Array.isArray(distantes)) return;
            const t = new Map(Object.entries(toutes()));
            for (const [k, v] of Object.entries(distantes)) {
                if (v && typeof v === 'object' && (!t.has(k) || (v.at || 0) > (t.get(k).at || 0))) t.set(k, v);
            }
            localStorage.setItem(CLE, JSON.stringify(Object.fromEntries(t)));
        } catch (e) { /* hors ligne : la position d'ici reste valable */ }
    }

    window.MH = window.MH || {};
    window.MH.positions = { toutes, lire, ecrire, garder, envoyer, recevoir };
})();
