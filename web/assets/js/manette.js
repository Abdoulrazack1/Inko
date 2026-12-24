// manette.js — lire à la manette ou à la télécommande (LEC-18)
//
// Sur le canapé, devant la télévision ou avec une tablette posée, on tient une
// manette plutôt qu’un clavier. Le navigateur la voit par l’API Gamepad, qui
// ne prévient pas d’un appui : il faut relire l’état des boutons à chaque
// image. On ne le fait que tant qu’une manette est branchée, et seulement
// quand la page est visible.
//
// Disposition « standard » (Xbox, PlayStation, Switch Pro, 8BitDo) :
//   croix ◀ ▶ et LB / RB   page précédente / suivante (dans le sens de lecture)
//   croix ▲ ▼               défiler dans la planche
//   LT / RT                 chapitre précédent / suivant
//   A                       page suivante          B   quitter le zoom ou l’immersif
//   X / Y                   zoom − / +             Start   réglages
//   stick gauche            défiler en continu
//
// Les télécommandes de télévision envoient, elles, des touches (MediaTrackNext,
// ChannelUp…) : `touche()` les traduit dans les mêmes actions.
(function () {
    'use strict';
    if (window.MHManette) return;

    const BOUTONS = {
        14: 'pagePrec', 15: 'pageSuiv', 4: 'pagePrec', 5: 'pageSuiv',
        12: 'haut', 13: 'bas',
        6: 'chapPrec', 7: 'chapSuiv',
        0: 'pageSuiv', 1: 'retour',
        2: 'zoomMoins', 3: 'zoomPlus',
        9: 'reglages',
    };
    // Les actions qu’on peut tenir appuyées : elles se répètent.
    const REPETABLES = new Set(['pagePrec', 'pageSuiv', 'haut', 'bas', 'gauche', 'droite', 'zoomMoins', 'zoomPlus']);
    const DELAI_REPETITION = 450, PAS_REPETITION = 160, ZONE_MORTE = 0.25;

    const TOUCHES = {
        MediaTrackNext: 'chapSuiv', MediaTrackPrevious: 'chapPrec',
        ChannelUp: 'chapSuiv', ChannelDown: 'chapPrec',
        MediaFastForward: 'pageSuiv', MediaRewind: 'pagePrec',
        MediaPlayPause: 'pageSuiv', BrowserBack: 'retour', GoBack: 'retour',
    };

    /**
     * Les actions à lancer entre deux lectures de la manette.
     * @param {boolean[]} avant  boutons pressés à la lecture précédente
     * @param {boolean[]} maintenant
     * @param {{depuis:Object<number,number>, dernier?:Object<number,number>, t:number}} tenus  début de l’appui par bouton (modifié)
     * @returns {string[]}
     */
    function actions(avant, maintenant, tenus, disposition = BOUTONS) {
        const sortie = [];
        for (const [i, action] of Object.entries(disposition)) {
            const b = Number(i);
            if (!maintenant[b]) { delete tenus.depuis[b]; delete tenus.dernier?.[b]; continue; }
            if (!avant[b]) {
                tenus.depuis[b] = tenus.t;
                (tenus.dernier ||= {})[b] = tenus.t;
                sortie.push(action);
                continue;
            }
            if (!REPETABLES.has(action)) continue;
            const depuis = tenus.depuis[b] ?? tenus.t;
            const dernier = tenus.dernier?.[b] ?? depuis;
            if (tenus.t - depuis >= DELAI_REPETITION && tenus.t - dernier >= PAS_REPETITION) {
                (tenus.dernier ||= {})[b] = tenus.t;
                sortie.push(action);
            }
        }
        return sortie;
    }

    /** Vitesse de défilement du stick, en pixels par image ; 0 dans la zone morte. */
    function defilementStick(axe) {
        const v = Number(axe) || 0;
        if (Math.abs(v) < ZONE_MORTE) return 0;
        const n = (Math.abs(v) - ZONE_MORTE) / (1 - ZONE_MORTE);
        return Math.sign(v) * Math.round(4 + n * n * 28);
    }

    /** L’action d’une touche de télécommande, ou null. */
    const touche = (cle) => TOUCHES[cle] || null;

    /** @type {Object<number,string>} */
    let boutons = BOUTONS;
    let cibles = null, boucle = 0, precedent = [], /** @type {any} */ tenus = { depuis: {}, dernier: {}, t: 0 }, annonce = false;

    function lire() {
        boucle = 0;
        if (!cibles) return;
        const pads = (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter(Boolean);
        if (!pads.length) { precedent = []; return; }
        if (document.visibilityState === 'visible' && (boutons !== BOUTONS || !document.querySelector('.mh-modal, .mh-feuille.ouverte'))) {
            const p = pads[0];
            const presses = p.buttons.map(b => !!(b && (b.pressed || b.value > 0.5)));
            tenus.t = performance.now();
            for (const a of actions(precedent, presses, tenus, boutons)) executer(a);
            precedent = presses;
            const v = defilementStick(p.axes[1]);
            if (v) cibles.defiler?.(v);
        }
        boucle = requestAnimationFrame(lire);
    }

    /** Vrai si la page a ce geste. Sert aussi aux commandes vocales (A11-09). */
    function executer(a) {
        if (!cibles?.[a]) return false;
        try { cibles[a](); } catch (e) { window.MH?.err?.('manette.js', e); }
        return true;
    }

    function demarrer() {
        if (!boucle) boucle = requestAnimationFrame(lire);
    }

    /**
     * Branche la manette sur un lecteur.
     * @param {Object<string,Function>} actionsLecteur  pagePrec, pageSuiv, avancer, reculer, haut, bas, chapPrec,
     *   chapSuiv, retour, zoomMoins, zoomPlus, reglages, defiler(px)
     * @param {Object<number,string>} [disposition] une autre action par bouton (PLT-11 : se déplacer dans les pages)
     */
    function brancher(actionsLecteur, disposition) {
        cibles = actionsLecteur;
        if (disposition) boutons = disposition;
        window.addEventListener('gamepadconnected', (e) => {
            demarrer();
            if (annonce) return;
            annonce = true;
            if (disposition) return;   // le mode télévision a dit le sien
            window.MH?.toast?.(`Manette « ${String(e.gamepad?.id || '').split('(')[0].trim() || 'branchée'} » : croix pour les pages, gâchettes pour les chapitres.`, 4000);
        });
        // Une manette déjà branchée avant l’ouverture de la page n’envoie
        // l’évènement qu’au premier appui : on regarde tout de suite.
        if (navigator.getGamepads && [...navigator.getGamepads()].some(Boolean)) demarrer();
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') demarrer(); });
        document.addEventListener('keydown', (e) => {
            const a = touche(e.key);
            if (!a || !cibles[a] || disposition || window.MH?.toucheIgnoree?.(e)) return;
            e.preventDefault();
            executer(a);
        });
    }

    window.MHManette = { brancher, executer, _interne: { actions, defilementStick, touche, BOUTONS } };
})();
