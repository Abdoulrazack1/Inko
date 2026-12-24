// ============================================================
// diagnostic.js — le rapport « copier mon diagnostic »
// ------------------------------------------------------------
// Partagé par Paramètres › Aide et le centre d'aide (HUB-02) : une panne se
// signale depuis l'endroit où l'on cherche de l'aide, pas seulement depuis
// les réglages.
//
// Sur une application qu'on héberge soi-même, c'est la différence entre
// « ça marche pas » — dont personne ne peut rien faire — et un rapport qui
// dit la version, le mode, la source active et ce qui a échoué.
//
// Ce que le rapport ne contient PAS est aussi important que ce qu'il
// contient : ni jeton, ni email, ni titre d'œuvre, ni adresse de hub. Un
// rapport qu'on hésite à coller dans un ticket public ne sert à rien.
// ============================================================
(function () {
    'use strict';
    if (window.MH?.diagnostic) return;
    const MH = window.MH;

    /** Taille lisible : 4.8 Mo se lit, 5033164 non. */
    function taille(n) {
        if (!Number.isFinite(n)) return '—';
        const u = ['o', 'Ko', 'Mo', 'Go'];
        let i = 0;
        while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
        return `${n.toFixed(i ? 1 : 0)} ${u[i]}`;
    }

    async function construireDiagnostic() {
        const L = [];
        const ajout = (cle, val) => L.push(`${String(cle).padEnd(18)} ${val}`);

        L.push('── Inko · diagnostic ──');
        ajout('Date', new Date().toISOString());
        // La version n'est exposée nulle part côté page : `/api/health` ne la
        // rend qu'en production (`APP_VERSION`), et le dev n'en a pas. Elle est
        // pourtant DANS le nom du cache du service worker — `inko-2.6.1-…` —
        // que `gen-precache.js` fabrique depuis `package.json`. On la lit là :
        // ça marche hors ligne, et sans compte.
        let version = '—';
        try {
            const cle = (await caches.keys()).find((k) => /^inko-\d/.test(k));
            if (cle) version = (cle.match(/^inko-([\d.]+)/) || [, '—'])[1];
        } catch (e) { /* caches indisponible : on reste sur '—' */ }
        ajout('Version', version);
        // Le MODE explique la moitié des symptômes rapportés : sans hub, une
        // page qui « ne charge rien » est un comportement, pas une panne.
        ajout('Mode', window.INKO_AUTONOME ? 'autonome (sans hub)' : 'hub');
        ajout('Connecté', window.API?.isLoggedIn?.() ? 'oui' : 'non');
        ajout('Source active', window.API?.sources?.current || '—');
        ajout('Langue', window.MH?.lang || '—');
        ajout('Thème', window.Storage?.getPref?.('theme') || 'dark');
        // `innerWidth` vaut 0 quand la fenêtre est masquée (onglet en arrière-
        // plan, panneau replié) : on retombe alors sur la taille de l'écran,
        // qui reste un renseignement utile.
        const l = window.innerWidth || window.screen?.width || 0;
        const h = window.innerHeight || window.screen?.height || 0;
        ajout('Écran', `${l}×${h} @${window.devicePixelRatio || 1}x`);
        ajout('En ligne', navigator.onLine ? 'oui' : 'non');
        // L'agent utilisateur dit le WebView d'Android, dont la version
        // explique à elle seule plusieurs classes de pannes de mise en page.
        ajout('Navigateur', (navigator.userAgent || '').slice(0, 120));

        try {
            const sw = await navigator.serviceWorker?.getRegistration?.();
            ajout('Service worker', sw ? (sw.active ? 'actif' : 'enregistré') : 'absent');
        } catch (e) { ajout('Service worker', 'inconnu'); }

        try {
            const q = await navigator.storage?.estimate?.();
            if (q) ajout('Stockage', `${taille(q.usage)} utilisés sur ${taille(q.quota)}`);
        } catch (e) { /* estimate() n'existe pas partout */ }

        try {
            const n = (window.UserData?.file?.() || []).length;
            ajout('À lire ensuite', `${n} entrée(s)`);
        } catch (e) { /* UserData absent sur les pages sans global.js */ }

        // ── Le temps au premier contenu UTILE ──
        //
        // Pas `load`, qui se déclenche sur une page encore vide de ce
        // qu'on venait y voir : l'instant que CHAQUE page déclare quand
        // son contenu est posé. Un « c'est lent chez moi » accompagné de
        // dix chiffres se répare ; l'autre, non.
        const mes = (window.MH?.mesuresContenu?.() || []).slice(-10).reverse();
        L.push('');
        L.push(`── temps au premier contenu utile (${mes.length} dernier(s) relevé(s)) ──`);
        if (!mes.length) L.push('(aucun — les pages visitées n’en ont pas encore posé)');
        for (const m of mes) {
            const quand = new Date(m.le || Date.now()).toISOString().slice(11, 19);
            L.push(`${quand}  ${String(m.page).padEnd(14)} ${String(m.ms).padStart(6)} ms`);
        }

        // ── Les erreurs, de la plus récente à la plus ancienne ──
        const err = (window.MH?.errors || []).slice(-15).reverse();
        L.push('');
        L.push(`── ${err.length} dernière(s) erreur(s) sur ${(window.MH?.errors || []).length} retenue(s) ──`);
        if (!err.length) L.push('(aucune)');
        for (const e of err) {
            const quand = new Date(e.at || Date.now()).toISOString().slice(11, 19);
            L.push(`${quand}  ${e.ctx || '?'} : ${String(e.msg || '').slice(0, 160)}${e.rid ? ` [réf. ${e.rid}]` : ''}`);
        }

        // ── HUB-09 : les plantages gardés sur cet appareil ──
        const pl = (window.MH?.plantages?.() || []).slice().reverse();
        L.push('');
        L.push(`── ${pl.length} plantage(s) gardé(s) sur cet appareil ──`);
        if (!pl.length) L.push('(aucun)');
        for (const p of pl) {
            const quand = new Date(p.at || Date.now()).toISOString().slice(5, 19).replace('T', ' ');
            L.push(`${quand}  ${p.page || '?'} · ${p.type || '?'}${p.n > 1 ? ` ×${p.n}` : ''} : ${String(p.msg || '').slice(0, 160)}`);
            if (p.pile) L.push(`    ${String(p.pile).slice(0, 300)}`);
        }

        // ── API-08 : les derniers problèmes vus par le HUB ──
        // Administrateur seulement (le journal dit qui a fait quoi). Les
        // références [réf. …] ci-dessus s'y retrouvent.
        if (window.API?.user?.role === 'admin') {
            try {
                const { lignes = [] } = await window.API.journalHub({ n: 15, niveau: 'avert' });
                L.push('');
                L.push(`── journal du hub : ${lignes.length} dernier(s) avertissement(s) ou erreur(s) ──`);
                if (!lignes.length) L.push('(aucun)');
                for (const l of lignes) {
                    const quand = String(l.t || '').slice(5, 19).replace('T', ' ');
                    const quoi = [l.statut, l.methode, l.route].filter(Boolean).join(' ');
                    L.push(`${quand}  ${quoi} [réf. ${l.rid || '?'}]${l.message ? ' : ' + String(l.message).slice(0, 160) : ''}`);
                }
            } catch (e) { /* hub ancien ou injoignable : le reste du rapport vaut quand même */ }
            // HUB-09 : les plantages du hub, gardés sur sa machine.
            try {
                const { plantages = [] } = await window.API.plantagesHub();
                L.push('');
                L.push(`── ${plantages.length} plantage(s) du hub ──`);
                if (!plantages.length) L.push('(aucun)');
                for (const p of plantages.slice(0, 10)) {
                    L.push(`${String(p.t || '').slice(5, 19).replace('T', ' ')}  ${p.type || '?'}${p.version ? ' (v' + p.version + ')' : ''} : ${String(p.message || '').slice(0, 160)}`);
                    if (p.pile) L.push('    ' + String(p.pile).split('\n').slice(0, 3).join(' | ').slice(0, 300));
                }
            } catch (e) { /* hub ancien : la route n'existe pas */ }
        }
        return L.join('\n');
    }

    /** @param {any} [ou] zone à remplir et bouton pressé */
    async function copierDiagnostic({ zone, bouton } = {}) {
        const texte = await construireDiagnostic();
        try {
            await navigator.clipboard.writeText(texte);
            MH.toast?.('Rapport copié — colle-le dans ton signalement');
        } catch (e) {
            // Le presse-papiers demande un contexte sûr et une permission. Sans
            // lui, on AFFICHE le rapport et on le sélectionne : l'utilisateur
            // fait Ctrl+C. Un « impossible de copier » sans rien d'autre
            // laisserait la seule information utile hors de portée.
            if (zone) {
                zone.textContent = texte;
                zone.hidden = false;
                bouton?.setAttribute('aria-expanded', 'true');
                const r = document.createRange();
                r.selectNodeContents(zone);
                const sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(r);
            }
            MH.toast?.('Copie refusée par le navigateur — le rapport est sélectionné, fais Ctrl+C');
        }
    }


    window.MH.diagnostic = { construire: construireDiagnostic, copier: copierDiagnostic };
})();
