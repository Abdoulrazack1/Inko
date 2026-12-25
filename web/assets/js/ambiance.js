// ============================================================
// ambiance.js — un son de fond qui suit ce qu'on lit (LEC-22)
// ------------------------------------------------------------
// Dans les deux lecteurs : « ⋯ › Ambiance ». Allumée, elle choisit d'après les
// genres de la série (la pluie pour une romance, le vent pour une aventure), et
// retient ce qu'on préfère pour chacune : un autre son, une station de musique,
// ou rien. Éteinte, elle ne charge rien.
//
// Ce fichier est petit et toujours là ; les sons (ambiance-sons.js) et la
// feuille (ambiance-ecran.js) ne viennent que quand on s'en sert.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;
    const CLE = 'ambiance', GARDEES = 300;

    // Le premier qui correspond gagne : le plus précis d'abord.
    const GENRES = [
        ['cloches', 'martial arts|arts martiaux|wuxia|xianxia|xuanhuan|murim|cultivation|samurai|ninja|mythologie|mythology|historique|historical|history|histoire|philosophi|religio'],
        ['nappe', 'sci fi|science fiction|mecha|cyberpunk|space|espace|psycholog|virtual reality|realite virtuelle|video games|jeux video|dystop|system'],
        ['orage', 'horror|horreur|thriller|gore|vampire|zombie|crime|mafia|demon|post apocalyp|tragedy|tragedie|ghost|fantome'],
        ['train', 'detective|policier|police|enquete|western|travel|voyage'],
        ['mer', 'pirate|mermaid|sirene|ocean|sea stories|maritime|sport'],
        ['feu', 'fantasy|fantastique|isekai|magic|magie|medieval|conte|fairy tale|cooking|cuisine|gourmet'],
        ['vent', 'adventure|aventure|mystery|mystere|survival|survie|supernatural|surnaturel|action|military|militaire|guerre|war'],
        ['pluie', 'romance|drama|drame|josei|shoujo|shojo|girls love|boys love|poetry|poesie|music|musique'],
        ['nuit', 'slice of life|tranche de vie|iyashikei|comedy|comedie|school|scolaire|ecole|animal|animaux|children|enfant|jeunesse'],
    ].map(([son, l]) => /** @type {[string, RegExp]} */ ([son, new RegExp(`(?:^|[^a-z])(?:${l})`)]));
    const plat = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[-_/]+/g, ' ');
    /** Le son qui va avec ces genres, et le genre qui l'a décidé. */
    function deviner(genres) {
        const l = (genres || []).map((g) => plat(g?.name || g));
        for (const [son, re] of GENRES) { const i = l.findIndex((g) => re.test(g)); if (i >= 0) return { son, genre: String(genres[i]?.name || genres[i]) }; }
        return { son: 'pluie', genre: '' };
    }

    const lire = () => { const p = window.Storage?.getPref?.(CLE); return { active: false, volume: .5, series: {}, ...(p && typeof p === 'object' ? p : {}) }; };
    const ecrire = (quoi) => window.Storage?.setPref?.(CLE, { ...lire(), ...quoi });

    let serie = { cle: '', genres: /** @type {any[]} */ ([]) };
    /** Ce que joue cette série : un son, « station:jazz » ou « rien ». */
    const choix = () => new Map(Object.entries(lire().series)).get(serie.cle) || deviner(serie.genres).son;
    function choisir(quoi) {
        const l = Object.entries(lire().series).filter(([k]) => k !== serie.cle);
        if (quoi) l.push([serie.cle, quoi]);
        ecrire({ series: Object.fromEntries(l.slice(-GARDEES)), ...(quoi ? { active: true } : {}) });
        return appliquer(true);
    }
    async function appliquer(voulu = false) {
        const { active, volume } = lire(), quoi = active ? choix() : 'rien', station = quoi.startsWith('station:') ? quoi.slice(8) : '';
        window.Music?.ambiance?.(station, voulu);
        if (quoi === 'rien' || station) { window.MHSons?.taire(); return; }
        await MH.charger('assets/js/ambiance-sons.js');
        window.MHSons.regler(volume);
        window.MHSons.jouer(quoi);
    }
    async function ouvrir() {
        try {
            await Promise.all([MH.charger('assets/js/feuille.js'), MH.charger('assets/js/ambiance-sons.js'), MH.charger('assets/js/ambiance-ecran.js')]);
            window.MHAmbianceEcran.ouvrir({ lire, ecrire, choix, choisir, appliquer, auto: () => deviner(serie.genres), manuel: () => new Map(Object.entries(lire().series)).has(serie.cle) });
        } catch (e) { MH.toastErreur(e); }
    }

    /**
     * Ajoute « Ambiance » au menu du lecteur, et la lance si elle est allumée.
     * @param {HTMLElement|null} menu
     * @param {{ id: any, tags?: any[], genres?: any[] }} manga
     */
    function brancher(menu, manga) {
        if (!menu || !manga) return;
        const b = document.createElement('button');
        b.className = 'reader-pop-item'; b.id = 'btnAmbiance'; b.setAttribute('role', 'menuitem');
        b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M7 15a4 4 0 1 1 .8-7.9A5.5 5.5 0 0 1 18.3 9 3.5 3.5 0 0 1 17.5 15"/><path d="M8 19v1M12 17v3M16 19v1"/></svg><span>Ambiance</span>';
        b.addEventListener('click', ouvrir);
        menu.insertBefore(b, menu.querySelector('.reader-pop-zoom'));
        const cle = `${window.API.sources.current}/${manga.id}`;
        if (cle === serie.cle) return;       // la barre se redessine à chaque chapitre
        serie = { cle, genres: manga.tags || manga.genres || [] };
        if (lire().active) MH.auRepos(() => appliquer().catch((e) => MH.err?.('ambiance.js', e)));
    }

    window.MHAmbiance = { brancher, deviner, eteindre: () => ecrire({ active: false }) };
})();
