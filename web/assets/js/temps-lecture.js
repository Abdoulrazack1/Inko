// ============================================================
// temps-lecture.js — le temps passé à lire, dans les trois lecteurs (STA-03)
// ------------------------------------------------------------
// Ce compteur vivait dans le lecteur d'images : les romans et les fichiers
// importés ne comptaient pas une minute. Les statistiques, l'objectif du jour
// et la rétrospective les ignoraient.
//
// Compté par TRANCHES envoyées régulièrement, pas au départ de la page :
// fermer l'application, verrouiller le téléphone ou perdre la batterie
// n'enverrait alors jamais rien.
//
// Deux choses arrêtent le compteur : l'onglet passé en arrière-plan, et dix
// minutes sans un geste. Un écran laissé allumé sur une page, un ordinateur
// sorti de veille le matin ne sont pas de la lecture.
//
// En lecture privée, rien n'est compté : la bannière promet que rien ne reste,
// et ce temps portait le nom de la série jusque dans les statistiques.
// ============================================================
(function () {
    'use strict';
    const TRANCHE = 30000;           // un envoi toutes les 30 s
    const PREMIERE = 6000;           // la première plus tôt : une lampe reliée (INT-09) n'attend pas
    const PLANCHER = 5;              // sous 5 s, ce n'est pas de la lecture
    const REPOS = 10 * 60 * 1000;    // sans geste au-delà, on n'est plus là
    const GESTES = ['scroll', 'pointerdown', 'pointermove', 'wheel', 'touchstart', 'keydown'];

    /**
     * Le compteur seul : ni page ni réseau, l'heure vient de l'appelant.
     * @param {number} depart
     */
    function compteur(depart, visibleAuDepart = true) {
        let credit = 0, derniere = depart, geste = depart, visible = visibleAuDepart;
        const avancer = (t) => {
            if (visible) credit += Math.max(0, Math.min(t, geste + REPOS) - derniere) / 1000;
            derniere = t;
        };
        return {
            avancer,
            geste(t) { avancer(t); geste = t; },
            visible(t, v) { avancer(t); visible = v; if (v) geste = t; },
            /** Oublie ce qui n'est pas encore parti. */
            jeter(t) { avancer(t); credit = 0; },
            /** Les secondes à envoyer, ou 0 : ce qui manque au plancher reste pour la suite. */
            prendre() {
                if (credit < PLANCHER) return 0;
                const s = Math.round(credit);
                credit = 0;
                return s;
            },
        };
    }

    let enCours = null, ecoute = false;

    /** Lecture privée, partout ou pour cette série. Le lecteur de fichiers n'a pas global.js : il lit la même clé. */
    function privee() {
        if (window.MH?.isIncognito) return window.MH.isIncognito(enCours?.serie?.mangaId);
        try { return sessionStorage.getItem('inko_incognito') === '1'; } catch (e) { return false; }
    }

    /**
     * Compte la lecture de la page ouverte. Un seul compteur par page : un
     * second appel change seulement la série.
     * @param {{ mangaId?: string, source?: string }} [serie]
     */
    function compterLaLecture(serie) {
        if (enCours) { enCours.serie = serie; return; }
        const c = compteur(Date.now(), !document.hidden);
        enCours = { c, serie };
        const verser = () => {
            if (privee()) { c.jeter(Date.now()); return; }
            c.avancer(Date.now());
            const s = c.prendre();
            if (s) window.API?.me?.ajouterTempsLecture?.(s, enCours.serie);
        };
        document.addEventListener('visibilitychange', () => {
            c.visible(Date.now(), !document.hidden || ecoute);
            if (document.hidden) verser();          // on verse EN PARTANT
        });
        GESTES.forEach((g) => window.addEventListener(g, gesteDeLecture, { passive: true, capture: true }));
        setTimeout(verser, PREMIERE);
        setInterval(verser, TRANCHE);
        window.addEventListener('pagehide', verser);   // dernière chance
    }

    /** Une page tournée à la manette ou depuis un autre appareil est un geste aussi. */
    function gesteDeLecture() {
        if (!enCours) return;
        // Le clic qui quitte la lecture privée passe ici avant d'agir : ce qui précède est oublié.
        if (privee()) enCours.c.jeter(Date.now());
        enCours.c.geste(Date.now());
    }

    /** ROM-07 : un roman écouté, écran éteint, est un roman lu. */
    function ecouteDeLecture(oui) { ecoute = oui; enCours?.c.visible(Date.now(), !document.hidden || oui); }

    window.MH = window.MH || {};
    window.MH.compterLaLecture = compterLaLecture;
    window.MH.gesteDeLecture = gesteDeLecture;
    window.MH.ecouteDeLecture = ecouteDeLecture;
    window.MHTempsLecture = { compteur, REPOS, PLANCHER };
})();
