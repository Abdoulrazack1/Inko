// ============================================================
// commandes-vocales.js — « Page suivante », « reprendre » (A11-09)
// ------------------------------------------------------------
// Pour lire sans les mains : téléphone posé, doigts occupés, geste difficile.
//
// La voix ne quitte pas l'appareil. Par défaut, le navigateur enverrait le son
// à un service en ligne ; Inko demande la reconnaissance locale
// (`processLocally`) et refuse de démarrer sans elle.
//
// Les gestes sont ceux de la manette (manette.js) : une commande fait ce que
// ferait le bouton. Chargé par global.js quand le réglage est allumé, sur
// l'accueil et dans les deux lecteurs, et par Paramètres pour l'allumer.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;
    if (window.MHCommandes) return;

    const CLE = 'inko_commandes_voix';
    const MOTS_MAX = 5;          // au-delà, c'est une conversation, pas une commande
    const DEPARTS_VAINS = 4;     // le micro se coupe aussitôt : on n'insiste pas

    // Les formules reconnues, sans apostrophe : c'est ainsi qu'elles se comparent.
    const PHRASES = {
        fr: {
            avancer: 'page suivante|suivante|suivant|tourne la page|avance',
            reculer: 'page précédente|précédente|précédent|page d avant|recule',
            chapSuiv: 'chapitre suivant|prochain chapitre',
            chapPrec: 'chapitre précédent|chapitre d avant',
            bas: 'descends|plus bas',
            haut: 'remonte|plus haut',
            zoomPlus: 'agrandis|zoom avant',
            zoomMoins: 'réduis|zoom arrière',
            reglages: 'réglages|ouvre les réglages',
            retour: 'ferme|fermer',
            reprendre: 'reprendre|reprends|reprendre la lecture',
            accueil: 'accueil|retour à l accueil',
            bibliotheque: 'bibliothèque|ouvre la bibliothèque',
            arreter: 'arrête d écouter|arrête l écoute|coupe le micro',
        },
        en: {
            avancer: 'next page|next|turn the page|forward',
            reculer: 'previous page|previous|page before|go back',
            chapSuiv: 'next chapter|following chapter',
            chapPrec: 'previous chapter|chapter before',
            bas: 'scroll down|down',
            haut: 'scroll up|up',
            zoomPlus: 'zoom in|bigger',
            zoomMoins: 'zoom out|smaller',
            reglages: 'settings|open settings',
            retour: 'close|close that',
            reprendre: 'resume|continue reading',
            accueil: 'home|go home',
            bibliotheque: 'library|open the library',
            arreter: 'stop listening|mute the microphone',
        },
    };

    const net = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

    /**
     * L'action d'une phrase entendue, ou null. La formule la plus longue
     * gagne : « chapitre suivant » n'est pas « suivant ».
     * @param {string} texte
     * @param {'fr'|'en'} langue
     */
    function comprendre(texte, langue) {
        const t = net(texte);
        if (!t || t.split(' ').length > MOTS_MAX) return null;
        let trouvee = null, longueur = 0;
        for (const [action, formules] of Object.entries(PHRASES[langue])) {
            for (const f of formules.split('|')) {
                const n = net(f);
                if (n.length > longueur && ` ${t} `.includes(` ${n} `)) { trouvee = action; longueur = n.length; }
            }
        }
        return trouvee;
    }

    const langue = () => (MH.lang && MH.lang !== 'fr' ? 'en' : 'fr');
    const etiquette = () => (langue() === 'fr' ? 'fr-FR' : 'en-GB');
    const Reco = () => window.SpeechRecognition;
    /** Seuls les navigateurs qui savent reconnaître la voix sur l'appareil. */
    const possible = () => typeof Reco()?.available === 'function';
    const allumee = () => { try { return localStorage.getItem(CLE) === '1'; } catch (e) { return false; } };
    const noter = (oui) => { try { if (oui) localStorage.setItem(CLE, '1'); else localStorage.removeItem(CLE); } catch (e) { MH.err?.('commandes-vocales.js', e); } };

    const GLOBALES = {
        reprendre: () => { location.href = 'accueil.html?reprendre=1'; },
        accueil: () => { location.href = 'accueil.html'; },
        bibliotheque: () => { location.href = 'bibliotheque.html'; },
        arreter: () => eteindre(),
    };
    /** Vrai si la page savait faire. */
    function executer(action) {
        if (GLOBALES[action]) { GLOBALES[action](); return true; }
        return !!window.MHManette?.executer?.(action);
    }

    // ── Le témoin : tant que le micro écoute, cela se voit ─────
    let temoin = null, repli = 0;
    function montrer(texte) {
        MH.poserStyle('css-commandes-vocales', `
.cv-temoin {
    position: fixed; z-index: 95; right: var(--sp-3);
    top: calc(var(--reader-tb, var(--zone-haut)) + var(--lecteur-barre, var(--haut-h, 56px)) + var(--sp-2));
    display: inline-flex; align-items: center; gap: var(--sp-2);
    min-height: 44px; padding: 0 var(--sp-3);
    border: 0; border-radius: var(--r-pastille);
    background: var(--bg2); color: var(--text); box-shadow: var(--ombre);
    font: 600 var(--t-s)/1 var(--font-body); cursor: pointer;
}
.cv-temoin svg { width: 18px; height: 18px; color: var(--accent-text); }
.cv-temoin.repliee .cv-mot { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
@media (min-width: 900px) {
    /* Sur l'accueil, à droite, il cacherait les chiffres du jour. */
    body:not(.page-body) .cv-temoin { right: auto; left: 50%; transform: translateX(-50%); }
}
html[data-encre] .cv-temoin { box-shadow: none; }`);
        if (!temoin) {
            temoin = document.createElement('button');
            temoin.type = 'button';
            temoin.className = 'cv-temoin';
            temoin.title = 'Arrêter l’écoute';
            temoin.append(document.createRange().createContextualFragment(MH.icon('micro')));
            const mot = document.createElement('span');
            mot.className = 'cv-mot';
            mot.setAttribute('role', 'status');
            temoin.append(mot);
            temoin.addEventListener('click', eteindre);
            document.body.append(temoin);
        }
        temoin.querySelector('.cv-mot').textContent = texte;
        temoin.classList.remove('repliee');
        clearTimeout(repli);
        repli = window.setTimeout(() => temoin?.classList.add('repliee'), 4000);
    }

    // ── L'écoute ──────────────────────────────────────────────
    let reco = null, voulue = false, depart = 0, vains = 0;

    const PANNES = {
        'not-allowed': 'Le micro est refusé. Autorise-le pour Inko dans ton navigateur, puis réessaie.',
        'audio-capture': 'Aucun micro trouvé sur cet appareil.',
        'service-not-allowed': 'La reconnaissance de la voix n’est pas disponible sur cet appareil.',
        'language-not-supported': 'La reconnaissance de la voix n’est pas disponible sur cet appareil.',
    };

    /** Démarre ; la promesse échoue si le micro ou la langue manquent. */
    function ecouter() {
        voulue = true;
        return new Promise((ok, ko) => {
            const R = Reco();
            reco = new R();
            reco.lang = etiquette();
            reco.continuous = true;
            reco.interimResults = false;
            reco.processLocally = true;      // jamais par un service en ligne
            reco.onstart = () => { depart = Date.now(); montrer('J’écoute'); ok(); };
            reco.onresult = (e) => {
                for (let i = e.resultIndex; i < e.results.length; i++) {
                    if (!e.results[i].isFinal) continue;
                    const dit = e.results[i][0].transcript, action = comprendre(dit, langue());
                    if (action && executer(action) && temoin) montrer(String(dit).trim());
                }
            };
            reco.onerror = (e) => {
                const panne = PANNES[e.error];
                if (!panne) return;          // un silence, une coupure : `end` relance
                arreter();
                ko(new Error(panne));
            };
            reco.onend = () => {
                if (!voulue || document.hidden) return;
                vains = Date.now() - depart < 1000 ? vains + 1 : 0;
                if (vains >= DEPARTS_VAINS) { arreter(); return; }
                window.setTimeout(() => { if (voulue && !document.hidden) relancer(); }, 300);
            };
            relancer();
        });
    }
    function relancer() { try { reco?.start(); } catch (e) { /* déjà en marche */ } }
    function arreter() {
        voulue = false;
        try { reco?.abort(); } catch (e) { /* déjà arrêté */ }
        reco = null;
        temoin?.remove(); temoin = null;
    }

    /** Coupe le micro et le réglage ; un geste le rallume. */
    function eteindre() {
        arreter();
        noter(false);
        MH.annuler('Commandes vocales arrêtées', { libelle: 'Reprendre l’écoute', surAnnulation: async () => { await ecouter(); noter(true); } });
    }

    /**
     * Allume le réglage : langue présente sur l'appareil (téléchargée au
     * besoin), micro autorisé.
     * @param {(etape: string) => void} dire
     */
    async function activer(dire) {
        const demande = { langs: [etiquette()], processLocally: true };
        const etat = possible() ? await Reco().available(demande) : 'unavailable';
        if (etat === 'unavailable') throw new Error('Ce navigateur ne sait pas reconnaître ta langue sur l’appareil, et Inko n’envoie pas ta voix ailleurs.');
        if (etat !== 'available') {
            dire('Téléchargement de la langue…');
            if (!(await Reco().install(demande))) throw new Error('La langue n’a pas pu être téléchargée. Réessaie plus tard.');
        }
        dire('Autorise le micro.');
        await ecouter();
        arreter();                       // l'essai suffit : on écoutera dans le lecteur
        noter(true);
    }
    function desactiver() { arreter(); noter(false); }

    // Un onglet caché n'écoute pas.
    document.addEventListener('visibilitychange', () => {
        if (!voulue) return;
        if (document.hidden) { try { reco?.stop(); } catch (e) { /* déjà arrêté */ } }
        else relancer();
    });
    window.addEventListener('pagehide', () => { if (reco) arreter(); });

    window.MHCommandes = { comprendre, possible, allumee, activer, desactiver, PHRASES };

    if (allumee() && possible() && !document.getElementById('segCommandesVoix')) {
        ecouter().catch((e) => MH.toast(e.message, 5000));
    }
})();
