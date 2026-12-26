// parametres-liseuses.js — l’accès des liseuses (OPDS), le flux RSS et l’agenda
window.MHParametres = window.MHParametres || {};
window.MHParametres.liseuses = function (L) {
    'use strict';
    const MH = window.MH, API = window.API;

    // ── FEA-28 : liseuses (OPDS) ─────────────────────────
    // Le jeton n'est montré qu'UNE fois, à la création : le serveur n'en garde
    // que l'empreinte. L'adresse proposée est celle du hub sur le réseau —
    // jamais 127.0.0.1, qui désignerait la liseuse elle-même.
    function adresseOpds(liens) {
        const boucle = /^(localhost|127\.|\[?::1\]?$)/.test(location.hostname);
        if (!boucle && /^https?:$/.test(location.protocol)) return location.origin + '/api/opds';
        return (liens || [])[0] || location.origin + '/api/opds';
    }
    /** « Copier » à côté d'une valeur montrée une seule fois (liseuses, flux). */
    async function copierChamp(e) {
        const b = e.target.closest('[data-copier]');
        if (!b) return;
        const code = document.getElementById(b.dataset.copier);
        try { await navigator.clipboard.writeText(code.textContent); MH.toast?.('Copié'); }
        catch (err) {
            const r = document.createRange(), sel = window.getSelection();
            r.selectNodeContents(code);
            sel.removeAllRanges(); sel.addRange(r);
            MH.toast?.('Copie refusée par le navigateur — le texte est sélectionné, fais Ctrl+C');
        }
    }
    async function carteOpds() {
        const carte = document.getElementById('cardOpds');
        if (!carte || window.INKO_MOI_LOCAL || !window.API?.isLoggedIn?.() || !API.me.opds) return;
        let etat;
        try { etat = await API.me.opds(); } catch (e) { return; }   // serveur plus ancien : pas de carte
        carte.hidden = false;
        const $ = (id) => document.getElementById(id);
        const peindre = () => {
            $('opdsEtat').textContent = etat.actif ? 'Accès ouvert' : 'Accès fermé';
            $('opdsDetail').textContent = !etat.actif
                ? 'La liseuse reçoit un jeton à elle, jamais ton mot de passe. Tu peux le retirer à tout moment.'
                : (etat.utiliseLe ? `Dernière visite d’une liseuse ${MH.relTime(etat.utiliseLe)}.`
                    : 'Aucune liseuse ne s’est encore connectée.')
                  // INT-02 : un jeton d'avant la synchronisation KOReader ne la permet pas.
                  + (etat.koreader === false ? ' Pour synchroniser KOReader, crée un nouveau jeton.' : '');
            $('btnOpdsCreer').textContent = etat.actif ? 'Nouveau jeton' : 'Ouvrir l’accès';
            $('btnOpdsRevoquer').hidden = !etat.actif;
            // INT-01 : un serveur plus ancien ne connaît pas ce réglage.
            $('opdsLigneProgression').hidden = !etat.actif || etat.progression === undefined;
            $('opdsProgression').checked = !!etat.progression;
        };
        $('opdsProgression').addEventListener('change', async (e) => {
            const voulu = e.target.checked;
            try { await API.me.reglerOpds({ progression: voulu }); etat = { ...etat, progression: voulu }; }
            catch (err) { MH.toastErreur(err, 'Le réglage n’a pas pu être enregistré.'); peindre(); }
        });
        peindre();
        $('btnOpdsCreer').addEventListener('click', async () => {
            if (etat.actif && !await MH.confirm('La liseuse déjà réglée devra recevoir le nouveau jeton.', {
                title: 'Remplacer le jeton ?', okText: 'Remplacer' })) return;
            try {
                const r = await API.me.creerOpds();
                $('opdsAdresse').textContent = adresseOpds(r.liens);
                $('opdsAdresse2').textContent = adresseOpds(r.liens) + '/v2';
                $('opdsKoreader').textContent = adresseOpds(r.liens).replace(/\/opds$/, '/koreader');
                $('opdsKomga').textContent = adresseOpds(r.liens).replace(/\/opds$/, '/komga');   // INT-10
                $('opdsUtilisateur').textContent = r.utilisateur;
                $('opdsJeton').textContent = r.jeton;
                $('opdsFiche').hidden = false;
                etat = { ...etat, actif: true, utiliseLe: null };
                peindre();
            } catch (e) { MH.toast?.('L’accès n’a pas pu être ouvert — réessaie'); }
        });
        $('btnOpdsRevoquer').addEventListener('click', async () => {
            if (!await MH.confirm('Les liseuses réglées ne pourront plus lire ta bibliothèque.', {
                title: 'Fermer l’accès des liseuses ?', danger: true, okText: 'Fermer l’accès' })) return;
            try { await API.me.revoquerOpds(); } catch (e) { MH.toast?.('L’accès n’a pas pu être fermé — réessaie'); return; }
            $('opdsFiche').hidden = true;
            $('opdsJeton').textContent = '';
            etat = { ...etat, actif: false };
            peindre();
            MH.toast?.('Accès des liseuses fermé');
        });
        carte.addEventListener('click', copierChamp);
    }
    // ── MAJ-06 : flux RSS et agenda ICS ─────────────────
    // Même principe que les liseuses : les adresses portent un jeton montré
    // UNE fois, révocable seul.
    async function carteFlux() {
        const carte = document.getElementById('cardFlux');
        if (!carte || window.INKO_MOI_LOCAL || !window.API?.isLoggedIn?.() || !API.me.flux) return;
        let etat;
        try { etat = await API.me.flux(); } catch (e) { return; }   // serveur plus ancien : pas de carte
        carte.hidden = false;
        const $ = (id) => document.getElementById(id);
        const peindre = () => {
            $('fluxEtat').textContent = etat.actif ? 'Adresses ouvertes' : 'Adresses fermées';
            $('fluxDetail').textContent = !etat.actif
                ? 'Chaque adresse contient un jeton à elle : qui la connaît peut lire ces deux flux, rien d’autre. Tu peux la couper à tout moment.'
                : (etat.utiliseLe ? `Dernière lecture ${MH.relTime(etat.utiliseLe)}.` : 'Aucun lecteur de flux ni agenda ne les a encore lues.');
            $('btnFluxCreer').textContent = etat.actif ? 'Nouvelles adresses' : 'Créer les adresses';
            $('btnFluxRevoquer').hidden = !etat.actif;
        };
        peindre();
        $('btnFluxCreer').addEventListener('click', async () => {
            if (etat.actif && !await MH.confirm('Les anciennes adresses cesseront de marcher : il faudra donner les nouvelles au lecteur de flux et à l’agenda.', {
                title: 'Remplacer les adresses ?', okText: 'Remplacer' })) return;
            try {
                const r = await API.me.creerFlux();
                $('fluxRss').textContent = r.rss;
                $('fluxIcs').textContent = r.ics;
                $('fluxFiche').hidden = false;
                etat = { ...etat, actif: true, utiliseLe: null };
                peindre();
            } catch (e) { MH.toastErreur?.(e); }
        });
        $('btnFluxRevoquer').addEventListener('click', async () => {
            if (!await MH.confirm('Le lecteur de flux et l’agenda ne recevront plus rien.', {
                title: 'Couper les adresses ?', danger: true, okText: 'Couper' })) return;
            try { await API.me.revoquerFlux(); } catch (e) { MH.toastErreur?.(e); return; }
            $('fluxFiche').hidden = true;
            $('fluxRss').textContent = ''; $('fluxIcs').textContent = '';
            etat = { ...etat, actif: false };
            peindre();
            MH.toast?.('Adresses coupées');
        });
        carte.addEventListener('click', copierChamp);
    }

    return { carteFlux, carteOpds };
};
