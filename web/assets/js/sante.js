// sante.js — « Vérifier et réparer », en un bouton (HUB-06, PAGE-19)
(function () {
    'use strict';
    const MH = window.MH;
    const CAUSES = {
        certificat: 'certificat refusé', domaine: 'adresse introuvable', limite: 'trop de demandes, à réessayer plus tard',
        refus: 'le site refuse Inko', lenteur: 'trop lente à répondre', panne: 'en panne',
    };
    const NOMS = { base: 'Base de données', sauvegarde: 'Sauvegardes', couvertures: 'Couvertures', sources: 'Sources', fichiers: 'Fichiers de l’application' };

    /** Ce qui a été trouvé et fait, en clair. Une étape inconnue est ignorée. */
    function dire(e) {
        if (!NOMS[e.id]) return null;
        let texte = 'La vérification n’a pas pu se faire.';
        if (e.id === 'base') {
            if (e.etat === 'ok') texte = 'Les tables sont saines.';
            else if (e.tables) texte = `Tables abîmées : ${e.tables.join(', ')}. Restaure une sauvegarde, plus bas dans cette page.`;
        } else if (e.id === 'sauvegarde') {
            if (e.etat === 'ok') texte = 'Une copie récente existe.';
            else if (e.etat === 'repare') texte = `Il n’y en avait pas de récente : elle vient d’être faite (${e.comptes} compte(s)).`;
            else if (e.raison === 'base') texte = 'Pas de nouvelle copie tant que la base est abîmée : l’ancienne est la bonne.';
        } else if (e.id === 'couvertures' && e.etat === 'ok') texte = 'La recherche des couvertures manquantes continue en arrière-plan.';
        else if (e.id === 'sources' && e.revenues) {
            texte = [e.revenues.length && `De nouveau joignable(s) : ${e.revenues.join(', ')}.`,
                e.muettes.length && `Sans réponse : ${e.muettes.map((s) => `${s.nom} (${CAUSES[s.cause] || CAUSES.panne})`).join(', ')}.`]
                .filter(Boolean).join(' ') || 'Aucune source n’est en panne.';
        } else if (e.id === 'fichiers' && e.etat !== 'panne') texte = e.etat === 'attention' ? 'Une nouvelle version est prête : recharge la page.' : 'Les fichiers sont à jour.';
        return { nom: NOMS[e.id], etat: e.etat, texte };
    }

    async function fichiers() {
        const reg = await navigator.serviceWorker?.getRegistration?.();
        if (!reg) return null;
        try { await reg.update(); return { id: 'fichiers', etat: reg.waiting || reg.installing ? 'attention' : 'ok' }; }
        catch (e) { return { id: 'fichiers', etat: 'panne' }; }
    }

    async function lancer(bouton) {
        const zone = document.getElementById('santeResultat');
        bouton.disabled = true;
        zone.hidden = false;
        zone.innerHTML = '<li>Vérification en cours…</li>';
        try {
            const [r, f] = await Promise.all([window.API.reparerInstance(), fichiers()]);
            zone.innerHTML = MH.html`${[...r.etapes, f].filter(Boolean).map(dire).filter(Boolean).map((l) => MH.html`<li class="${l.etat}"><strong>${l.nom}</strong> — ${l.texte}</li>`)}`;
            document.dispatchEvent(new CustomEvent('inko:instance'));   // la carte au-dessus se relit
        } catch (e) {
            zone.hidden = true;
            MH.toastErreur(e, { onRetry: () => lancer(bouton) });
        } finally { bouton.disabled = false; }
    }

    async function brancher() {
        const ligne = document.getElementById('santeReparer');
        if (!ligne) return;
        await (window.API?.ready || Promise.resolve());
        if (window.API?.user?.role !== 'admin') return;
        ligne.hidden = false;
        document.getElementById('btnSante').addEventListener('click', (e) => lancer(e.currentTarget));
        document.getElementById('btnSanteCopier').addEventListener('click', () => document.getElementById('btnDiagCopier')?.click());
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', brancher); else brancher();
    window.MHSante = { dire };
})();
