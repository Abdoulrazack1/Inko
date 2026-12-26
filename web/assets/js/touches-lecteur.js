// touches-lecteur.js — UXD-24 : les touches des lecteurs, modifiables
//
// Les raccourcis des pages l'étaient déjà (global.js) ; ceux des lecteurs
// restaient écrits en dur, et la carte des réglages n'en disait rien. Chaque
// lecteur garde son `switch` sur les touches d'origine : `canonique` traduit
// la touche appuyée vers celle d'origine de l'action choisie.
(function () {
    'use strict';
    const CLE = 'raccourcis_lecteur';
    const IMAGES = 'images', ROMANS = 'romans';
    const ACTIONS = [
        { id: 'chapSuiv', defaut: 'n', label: 'Chapitre suivant', ou: [IMAGES, ROMANS] },
        { id: 'chapPrec', defaut: 'p', label: 'Chapitre précédent', ou: [IMAGES, ROMANS] },
        { id: 'chapitres', defaut: 'c', label: 'Liste des chapitres', ou: [IMAGES, ROMANS] },
        { id: 'reglages', defaut: 's', label: 'Réglages de lecture', ou: [IMAGES, ROMANS] },
        { id: 'notes', defaut: 'j', label: 'Mes notes de lecture', ou: [IMAGES, ROMANS] },
        { id: 'signet', defaut: 'b', label: 'Poser un signet', ou: [IMAGES] },
        { id: 'grille', defaut: 'g', label: 'Toutes les planches', ou: [IMAGES] },
        { id: 'textePage', defaut: 't', label: 'Texte de la page', ou: [IMAGES] },
        { id: 'pleinEcran', defaut: 'f', label: 'Plein écran', ou: [IMAGES] },
        { id: 'immersif', defaut: 'i', label: 'Mode immersif', ou: [IMAGES] },
        { id: 'defilement', defaut: 'a', label: 'Défilement automatique', ou: [IMAGES] },
        { id: 'ralentir', defaut: '[', label: 'Ralentir le défilement', ou: [IMAGES] },
        { id: 'accelerer', defaut: ']', label: 'Accélérer le défilement', ou: [IMAGES] },
        { id: 'zoomPlus', defaut: '+', label: 'Agrandir la page', ou: [IMAGES] },
        { id: 'zoomMoins', defaut: '-', label: 'Réduire la page', ou: [IMAGES] },
        { id: 'chercher', defaut: 'f', label: 'Rechercher dans le chapitre', ou: [ROMANS] },
    ];
    const BOUTONS = { btnChapTiroir: 'chapitres', btnNovelChapitres: 'chapitres', btnBookmark: 'signet', btnNotes: 'notes', btnAutoScroll: 'defilement',
        btnImmersive: 'immersif', btnGrillePlanches: 'grille', btnLirePage: 'textePage', btnNovelFind: 'chercher', btnNovelSettings: 'reglages' };

    const bas = (t) => (t && t.length === 1 ? t.toLowerCase() : t || '');
    function perso() {
        try { return JSON.parse(window.Storage?.getPref(CLE) || '{}') || {}; } catch (e) { return {}; }
    }
    const garder = (p) => window.Storage?.setPref(CLE, JSON.stringify(p));
    const de = (id, p = perso()) => (typeof p[id] === 'string' ? p[id] : ACTIONS.find((a) => a.id === id)?.defaut || '');
    const ensemble = (a, b) => a.ou.some((o) => b.ou.includes(o));

    /** Touche appuyée → touche d'origine de l'action, '' si plus rien n'y répond. */
    function canonique(touche, lecteur) {
        const t = bas(touche), p = perso();
        const ici = ACTIONS.filter((a) => a.ou.includes(lecteur));
        const action = ici.find((a) => de(a.id, p) === t);
        if (action) return action.defaut;
        return ici.some((a) => a.defaut === t) ? '' : t;   // les autres (flèches, Échap, « = »…) passent telles quelles
    }

    /**
     * Choisit une touche. Si une autre action du même lecteur l'avait, les
     * deux échangent : aucune ne se retrouve sans touche à l'insu de tous.
     * @returns {{echange: string|null}} le nom de l'action échangée
     */
    function choisir(id, touche) {
        const p = perso(), moi = ACTIONS.find((a) => a.id === id), t = bas(touche);
        if (!moi) return { echange: null };
        const avant = de(id, p);
        const autres = t ? ACTIONS.filter((a) => a.id !== id && ensemble(a, moi) && de(a.id, p) === t) : [];
        for (const a of autres) p[a.id] = avant;
        p[id] = t;
        for (const a of ACTIONS) if (p[a.id] === a.defaut) delete p[a.id];   // seul l'écart est gardé
        garder(p);
        return { echange: autres.length ? autres.map((a) => a.label).join(', ') : null };
    }

    const liste = () => { const p = perso(); return ACTIONS.map((a) => ({ ...a, touche: de(a.id, p) })); };

    /** À appeler par un lecteur : ses touches ne partent pas aux raccourcis des pages. */
    function reserver(lecteur) {
        const t = liste().filter((a) => a.ou.includes(lecteur) && a.touche).map((a) => a.touche);
        window.MH?.reserverTouches?.([...t, ...t.map((x) => x.toUpperCase())]);
        if (!Object.keys(perso()).length) return;
        // Les infobulles et le menu disent la touche choisie, pas celle d'origine.
        const dire = () => Object.entries(BOUTONS).forEach(([bouton, id]) => {
            const el = document.getElementById(bouton);
            if (!el) return;
            const t2 = de(id).toUpperCase(), rep = el.querySelector('kbd');
            if (rep && rep.textContent !== t2) { rep.textContent = t2; rep.hidden = !t2; }
            // Pendant un survol, infobulle.js a mis le titre de côté.
            if (!el.title) return;
            if (/ \([^()]\)$/.test(el.title) || el.dataset.touche !== undefined) {
                const nu = el.title.replace(/ \([^()]\)$/, ''), titre = t2 ? `${nu} (${t2})` : nu;
                el.dataset.touche = t2;
                if (el.title !== titre) el.title = titre;
            }
        });
        // Sur `window`, donc avant infobulle.js, qui lit le titre au même moment.
        for (const type of ['pointerover', 'focusin', 'click']) window.addEventListener(type, dire, true);
    }

    window.MHTouches = { canonique, choisir, liste, reserver, reinitialiser: () => garder({}) };
})();
