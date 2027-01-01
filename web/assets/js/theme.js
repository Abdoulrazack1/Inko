// ============================================================
// theme.js — Application du thème (clair/sombre) sur toutes les pages
// ============================================================
// À charger TÔT (juste après storage.js) pour éviter le flash.
// Source de vérité : Storage.getPref('theme') ('dark' | 'light' | 'auto').
// ============================================================
(function () {
    'use strict';

    // UXD-08 : le navigateur renonce parfois à animer un changement de page
    // (page déjà affichée, page d'arrivée sans transition). La page change
    // quand même ; ce n'est pas une erreur, mais une promesse rejetée que
    // personne n'attrape.
    window.addEventListener('unhandledrejection', (e) => {
        if (/^Transition was (aborted|skipped)/.test(e.reason?.message || '')) e.preventDefault();
    });

    function resolve(theme) {
        if (theme === 'light')  return 'light';
        if (theme === 'dark')   return 'dark';
        if (theme === 'amoled') return 'amoled';   // noir pur (OLED)
        // Audit AMEL-83 : contraste renforce (AAA). Ce n'est PAS une variante
        // de « clair » : il doit rester choisi explicitement, y compris quand
        // le systeme est en sombre — quelqu'un qui en a besoin en a besoin
        // tout le temps.
        if (theme === 'contrast') return 'contrast';
        // auto → suit le système
        try {
            return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
        } catch (e) { return 'dark'; }
    }

    /**
     * SEC-03 : pose une feuille écrite dans un script. La CSP refuse les
     * balises <style> en ligne — un texte injecté pourrait sinon repeindre la
     * page ou en lire des valeurs. Une feuille CONSTRUITE n'est pas du texte
     * interprété dans le document : elle n'a pas besoin d'autorisation.
     */
    const posees = new Set();
    window.MH = window.MH || {};
    window.MH.poserStyle = function (id, css) {
        if (posees.has(id)) return;
        posees.add(id);
        try {
            const f = new window.CSSStyleSheet();
            f.replaceSync(css);
            document.adoptedStyleSheets = [...document.adoptedStyleSheets, f];
            return;
        } catch (e) { /* navigateur d'avant 2019 (Android 8), Safari < 16.4 */ }
        const el = document.createElement('style');
        el.id = id;
        el.textContent = css;
        document.head.appendChild(el);
        if (el.sheet && el.sheet.cssRules.length) return;
        // Safari 15.4 à 16.3 refuse la balise sans offrir la feuille construite :
        // on ajoute les règles une à une à une feuille déjà chargée.
        const cible = Array.from(document.styleSheets || []).reverse().find(f => { try { return f.cssRules.length; } catch (e) { return false; } });
        let prof = 0, debut = 0;
        const net = css.replace(/\/\*[\s\S]*?\*\//g, '');
        for (let i = 0; cible && i < net.length; i++) {
            if (net[i] === '{') prof++;
            else if (net[i] === '}' && --prof === 0) {
                try { cible.insertRule(net.slice(debut, i + 1).trim(), cible.cssRules.length); } catch (e) { /* règle inconnue de ce navigateur */ }
                debut = i + 1;
            }
        }
    };

    // Audit A11Y-02 : au changement de thème, les propriétés qui portent une
    // `transition` gardaient l'ANCIENNE couleur. Mesuré : en basculant en clair,
    // les liens du pied de page (`.footer-col a`, qui a `transition: color`)
    // restaient à #b2afa5 — la valeur du thème sombre — sur fond clair #e7e4da,
    // soit 1.73:1 alors que le seuil AA est 4.5:1. Les éléments SANS transition
    // (.footer-desc, même variable) se mettaient bien à jour, ce qui rendait le
    // défaut invisible en lecture de code.
    // Correctif : on neutralise les transitions le temps du basculement, puis on
    // force un recalcul de style avant de les réactiver.
    function suspendTransitions() {
        window.MH.poserStyle('theme-switching', '.theme-bascule *,.theme-bascule *::before,.theme-bascule *::after{transition:none !important}');
        const racine = document.documentElement;
        racine.classList.add('theme-bascule');
        return () => {
            void document.documentElement.offsetHeight;   // force le recalcul
            requestAnimationFrame(() => {
                requestAnimationFrame(() => racine.classList.remove('theme-bascule'));
            });
        };
    }

    let booted = false;
    // UXD-10 : « Plus de contraste » demandé par le système (macOS, iOS,
    // Android, Windows) bascule l'édition contraste — tant que la personne
    // n'a pas choisi elle-même un thème. Un choix explicite (clair, sombre,
    // noir) reste respecté ; « Automatique » et l'absence de choix suivent
    // le système.
    const systemeContraste = () => {
        try { return window.matchMedia('(prefers-contrast: more)').matches; } catch (e) { return false; }
    };
    // Le thème réellement choisi, pas la valeur par défaut des préférences.
    const choixExplicite = () => {
        try { const p = JSON.parse(localStorage.getItem('mh_prefs') || '{}'); return (p && p.theme) || null; } catch (e) { return null; }
    };
    const suitLeSysteme = (theme) => { const c = theme || choixExplicite(); return !c || c === 'auto'; };
    // UXD-65 : le papier choisi dans le lecteur de romans vaut pour toute sa
    // page, barres et panneaux compris — sans toucher au thème de l'interface.
    let papier = null;   // { theme, fond }
    // Le cadre de chaque édition, pour la barre du navigateur. Écrit par gen-jetons.js.
    const CADRES = { light: '#edeae3', dark: '#0b0b0d', amoled: '#000000', contrast: '#f2f2f2' };
    function poserPapier(p) { papier = p; apply(); }
    function apply(theme) {
        // §13 : l'édition claire « Washi » est la référence → défaut clair.
        const t = papier ? papier.theme : suitLeSysteme(theme) && systemeContraste() ? 'contrast'
            : resolve(theme || (window.Storage?.getPref('theme')) || 'light');
        // Au tout premier appel (avant peinture) rien n'a encore de transition
        // en cours : inutile de payer le suspend.
        const restore = booted ? suspendTransitions() : null;
        document.documentElement.setAttribute('data-theme', t);
        // Met aussi à jour la meta theme-color pour la PWA
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) {
            meta.content = papier ? papier.fond : CADRES[t] || CADRES.dark;
        }
        if (restore) restore();
        booted = true;
    }

    // ── Couleur d'accent personnalisable ──
    // `hexToRgba` vivait ici pour fabriquer le halo de l'accent. Le §13 a
    // supprime le halo (`--orange-glow: transparent`) : la fonction n'avait
    // plus d'appelant, seulement l'air d'en avoir un.
    function lighten(hex, amt) {
        const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
        if (!m) return '#ff8c42';
        const c = [1,2,3].map(i => Math.max(0, Math.min(255, Math.round(parseInt(m[i],16) + 255 * amt))));
        return '#' + c.map(x => x.toString(16).padStart(2,'0')).join('');
    }
    function applyAccent(hex) {
        const accent = hex || window.Storage?.getPref('accent');
        const root = document.documentElement.style;
        // §13 : par défaut on laisse le double accent fonctionnel Kakishibu/Ai du CSS.
        // Un accent perso reste possible (power-user) mais écrase le double accent.
        // '#ff6b1a' = ancien orange par défaut (jamais un choix délibéré) → traité comme
        // « non défini » pour que les comptes existants héritent aussi du nouveau design.
        if (!accent || accent === '#c1531b' || accent.toLowerCase() === '#ff6b1a') {
            root.removeProperty('--accent'); root.removeProperty('--orange'); root.removeProperty('--orange2'); root.removeProperty('--orange-glow');
            root.removeProperty('--sur-couleur'); root.removeProperty('--accent-text');
            return;
        }
        root.setProperty('--accent', accent);
        root.setProperty('--orange', accent);
        root.setProperty('--orange2', lighten(accent, 0.12));
        root.setProperty('--orange-glow', 'transparent');   // §13 : aucun glow
        // A11Y-01 : les jetons de texte étaient calibrés pour l'accent par
        // défaut. Sur un vert, un rose ou un jaune choisis, le blanc des
        // boutons principaux tombait à 2:1. Le texte POSÉ sur l'accent prend
        // la couleur (blanc ou encre) qui contraste le plus ; l'accent
        // utilisé COMME texte est mêlé à l'encre de la page.
        const lum = luminance(accent);
        if (lum != null) {
            const blanc = 1.05 / (lum + 0.05), encre = (lum + 0.05) / (0.0115 + 0.05);   // encre ≈ #1a1a1e
            if (blanc >= 4.5 || encre >= 4.5) {
                root.setProperty('--sur-couleur', blanc >= encre ? '#fff' : '#1a1a1e');
            } else {
                // Ni blanc ni encre n'atteignent 4,5:1 (un violet moyen : 4,2
                // et 4,0). On assombrit l'APLAT juste assez pour le blanc,
                // en gardant la teinte choisie.
                let fond = accent;
                for (let i = 0; i < 12 && 1.05 / (luminance(fond) + 0.05) < 4.5; i++) fond = lighten(fond, -0.03);
                root.setProperty('--accent', fond);
                root.setProperty('--orange', fond);
                root.setProperty('--sur-couleur', '#fff');
            }
        }
        // 45 % d'accent : à 55 %, le vert tombait à 4,3:1 sur les surfaces claires.
        // Sans `color-mix` (Android 8), la propriété serait vidée à l'usage et
        // l'onglet actif perdrait sa couleur : l'accent nu vaut mieux.
        const melange = `color-mix(in srgb, ${accent} 45%, var(--text))`;
        const lu = !window.CSS || !CSS.supports || CSS.supports('color', 'color-mix(in srgb, red, red)');
        root.setProperty('--accent-text', lu ? melange : accent);
    }
    /** Luminance relative WCAG d'une couleur #rrggbb, ou null. */
    function luminance(hex) {
        const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
        if (!m) return null;
        const c = [1, 2, 3].map(i => { const v = parseInt(m[i], 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    }
    applyAccent();

    // ── Densité d'affichage ──
    // Les trois jeux de jetons existaient depuis l'étape 2 ; il n'y avait
    // aucun moyen de les choisir. `[data-densite]` était stylé, et
    // personne ne posait jamais l'attribut.
    //
    // Posé ici plutôt qu'ailleurs pour la même raison que le thème : il
    // change la taille des cartes et l'écart des grilles, donc il doit
    // être là AVANT la première peinture. Appliqué après coup, toute la
    // page se réorganiserait sous les yeux.
    //
    // « Confortable » est le défaut, et c'est l'ABSENCE d'attribut : un
    // défaut qui doit s'écrire quelque part finit par s'écrire deux fois.
    const DENSITES = ['compact', 'confortable', 'spacieux'];
    function applyDensite(d) {
        const v = d || window.Storage?.getPref?.('densite') || 'confortable';
        const root = document.documentElement;
        if (!DENSITES.includes(v) || v === 'confortable') root.removeAttribute('data-densite');
        else root.setAttribute('data-densite', v);
    }
    applyDensite();

    // ── A11-03 : taille de l'interface, de 90 à 150 % ──
    // `zoom` sur la racine agrandit TOUT d'un même facteur : textes,
    // boutons, marges, icônes. Agrandir seulement le texte casserait des
    // mises en page mesurées au pixel (cartes, barres, pieds de carte).
    //
    // Les requêtes média, elles, lisent toujours la vraie largeur. Une page
    // de 390 px à 150 % se mettrait en page sur 260 px avec des règles
    // écrites pour 390 : on plafonne donc le facteur pour que la largeur
    // utile ne descende jamais sous 360 px. Le réglage reste celui choisi ;
    // c'est son effet qui s'ajuste à la fenêtre.
    //
    // Les deux lecteurs ont leurs propres tailles (planches, texte) : ils
    // ne sont pas touchés.
    const ECHELLES = [90, 100, 115, 130, 150];
    const LARGEUR_MIN = 360;
    const lecteur = () => /\/(chapitre|lecture)\.html$/.test((typeof location !== 'undefined' && location.pathname) || '');
    function echelleEffective(v, largeur) {
        const voulu = ECHELLES.includes(+v) ? +v : 100;
        if (voulu <= 100 || !largeur) return voulu;
        const plafond = Math.floor((largeur / LARGEUR_MIN) * 100);
        return Math.max(100, Math.min(voulu, plafond));
    }
    // ── PLT-11 : mode télévision ──
    // Reconnue à son nom, ou choisie à la main (un ordinateur branché sur la
    // télévision). Le choix reste à l'appareil : le téléphone du même compte
    // n'est pas une télévision. L'application Android ajoute « InkoTele ».
    const TELES = /InkoTele|Android TV|GoogleTV|SMART-TV|SmartTV|Tizen|Web0S|webOS|BRAVIA|HbbTV|CrKey|\bAFT[A-Z]/i;
    const enTele = () => {
        try { const c = localStorage.getItem('inko_tele'); if (c) return c === '1'; } catch (e) { /* stockage refusé */ }
        return typeof navigator !== 'undefined' && TELES.test(navigator.userAgent || '') && !/Mobile/.test(navigator.userAgent || '');
    };
    // À trois mètres, une page faite pour 1280 px de large se lit bien.
    const echelleTele = (largeur) => Math.max(100, Math.min(300, Math.round((largeur || 0) / 1280 * 20) * 5));

    function applyEchelle(v) {
        const choix = v ?? window.Storage?.getPref?.('echelle') ?? 100;
        const root = document.documentElement;
        const largeur = typeof window !== 'undefined' && typeof window.innerWidth === 'number' ? window.innerWidth : 0;
        const tele = enTele();
        root.toggleAttribute?.('data-tele', tele);
        const eff = Math.max(tele ? echelleTele(largeur) : 0, lecteur() ? 100 : echelleEffective(choix, largeur));
        if (eff === 100) { root.removeAttribute('data-echelle'); root.style.removeProperty('zoom'); return 100; }
        root.setAttribute('data-echelle', String(eff));
        root.style.zoom = String(eff / 100);
        return eff;
    }
    applyEchelle();

    // UXD-21 : barre latérale large ou repliée. Posé tôt, comme le thème, pour
    // que la page n'arrive pas large avant de se resserrer. Sans choix, c'est la
    // largeur UTILE qui décide : à 150 %, une fenêtre de 1280 px n'en offre que 853.
    function poserRail() {
        const root = document.documentElement;
        let choix = null;
        try { choix = localStorage.getItem('inko_rail'); } catch (e) { /* stockage refusé */ }
        const utile = (window.innerWidth || 0) / (parseFloat(root.style.zoom) || 1);
        root.setAttribute('data-rail', choix || (utile >= 1280 ? 'large' : 'replie'));
        window.dispatchEvent?.(new CustomEvent('rail:change'));
    }
    window.MH.poserRail = poserRail;
    poserRail();
    let /** @type {any} */ echelleT = 0;
    if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', () => { clearTimeout(echelleT); echelleT = setTimeout(() => { applyEchelle(); poserRail(); }, 150); });

    // ── A11-04 : réduire les animations, en plus du réglage du système ──
    const systemeReduit = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
    const mouvementReduit = () => window.Storage?.getPref('animations') === 'reduites' || encreActive() || systemeReduit();
    function applyMouvement() {
        if (window.Storage?.getPref('animations') === 'reduites') document.documentElement.setAttribute('data-mouvement', 'reduit');
        else document.documentElement.removeAttribute('data-mouvement');
    }
    applyMouvement();
    window.MH.mouvementReduit = mouvementReduit;

    // ── LEC-19 : mode encre électronique (liseuses Kobo, Boox, PocketBook…) ──
    // Noir sur blanc, sans ombre, sans transparence ni animation, contrôles
    // plus grands ; dans le lecteur, un éclair noir à chaque page efface la
    // rémanence. Sa feuille de style ne se charge que s'il est choisi.
    function encreActive() { return window.Storage?.getPref('encre') === 'oui'; }
    function applyEncre(v = window.Storage?.getPref('encre')) {
        const root = document.documentElement;
        if (v !== 'oui') { root.removeAttribute('data-encre'); return false; }
        root.setAttribute('data-encre', '');
        if (typeof document !== 'undefined' && document.head && !document.getElementById('feuilleEncre')) {
            const l = document.createElement('link');
            l.id = 'feuilleEncre'; l.rel = 'stylesheet'; l.href = 'assets/css/encre.css';
            document.head.appendChild(l);
        }
        return true;
    }
    applyEncre();
    window.MH.encreActive = encreActive;
    // L'éclair noir d'une page tournée : l'écran repart d'un blanc propre.
    // 120 ms, le temps d'un rafraîchissement complet sur la plupart des liseuses.
    let /** @type {any} */ eclairT = 0;
    window.MH.eclairEncre = function () {
        if (!encreActive() || window.Storage?.getPref('encre_flash') === 'non' || !document.body) return false;
        let e = document.querySelector('.encre-eclair');
        if (!e) { e = document.createElement('div'); e.className = 'encre-eclair'; e.setAttribute('aria-hidden', 'true'); document.body.appendChild(e); }
        clearTimeout(eclairT);
        eclairT = setTimeout(() => e.remove(), 120);
        return true;
    };

    // ── A11-08 : palettes pour daltoniens ──
    // Le vert (réussi, lu) et le rouge (erreur) se confondent pour une
    // personne sur douze ; le vert et le bleu, pour les rares tritanopes.
    // La palette change ces quatre teintes de signal, pas l'accent choisi.
    const DALTONISMES = ['rouge-vert', 'bleu-jaune'];
    function applyDaltonisme(v = window.Storage?.getPref('daltonisme')) {
        if (DALTONISMES.includes(v)) document.documentElement.setAttribute('data-daltonisme', v);
        else document.documentElement.removeAttribute('data-daltonisme');
    }
    applyDaltonisme();
    // Un défilement demandé en `smooth` par un script ignore le CSS, donc
    // aussi le réglage du système : on l'aplanit à l'entrée, une fois.
    const aplanir = (cible, nom) => {
        const origine = cible && cible[nom];
        if (typeof origine !== 'function') return;
        cible[nom] = function (o, ...suite) {
            const doux = o && typeof o === 'object' && o.behavior === 'smooth' && mouvementReduit();
            return origine.call(this, doux ? { ...o, behavior: 'auto' } : o, ...suite);
        };
    };
    ['scrollTo', 'scrollBy', 'scrollIntoView'].forEach(n => aplanir(window.Element?.prototype, n));
    ['scrollTo', 'scrollBy'].forEach(n => aplanir(window, n));

    // Applique immédiatement (avant DOMContentLoaded → pas de flash)
    apply();

    // Réagit aux changements système si mode auto
    try {
        window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
            if ((window.Storage?.getPref('theme') || 'dark') === 'auto') apply('auto');
        });
    } catch (e) { window.MH?.err?.('theme.js', e); }
    try {
        window.matchMedia('(prefers-contrast: more)').addEventListener('change', () => {
            if (suitLeSysteme()) apply();
        });
    } catch (e) { window.MH?.err?.('theme.js', e); }

    // ── L'apparence, emportable ─────────────────────────────
    //
    // Trois réglages d'apparence vivent dans `Storage` — le thème, la
    // couleur d'accent, la densité — et six de plus pour la typographie
    // des romans. Les régler prend du temps, et ce temps était perdu à
    // chaque nouvel appareil : rien ne permettait de les emporter.
    //
    // CE QU'ON N'IMPORTE PAS, et c'est le cœur de la décision. Un
    // « thème personnalisé » pourrait vouloir dire un fichier qui pose
    // des variables CSS arbitraires. On s'y refuse : un fichier qui
    // s'échange pourrait alors rendre un texte invisible, ou repeindre
    // un bouton de suppression en bouton anodin. Ce qui passe est une
    // LISTE FERMÉE de réglages, chacun validé contre son domaine. Un
    // fichier de thème ne peut donc rien faire que l'interface des
    // réglages ne permette déjà.
    //
    // Et rien ne part nulle part : un fichier sur l'appareil, lu par
    // l'appareil. L'application promet de ne rien envoyer.
    const HEX = /^#[0-9a-f]{6}$/i;
    const CHAMPS = {
        theme:       (v) => ['light', 'dark', 'amoled', 'contrast', 'auto'].includes(v),
        accent:      (v) => typeof v === 'string' && HEX.test(v),
        densite:     (v) => DENSITES.includes(v),
        daltonisme:  (v) => ['aucune', 'rouge-vert', 'bleu-jaune'].includes(v),
        encre:       (v) => ['oui', 'non'].includes(v),   // LEC-19
        encre_flash: (v) => ['oui', 'non'].includes(v),
        echelle:     (v) => ECHELLES.includes(+v),
        novel_size:  (v) => Number.isFinite(+v) && +v >= 12 && +v <= 32,
        novel_lh:    (v) => Number.isFinite(+v) && +v >= 1.2 && +v <= 2.6,
        novel_width: (v) => Number.isFinite(+v) && +v >= 40 && +v <= 100,
        novel_font:  (v) => ['serif', 'sans', 'mono', 'aere'].includes(v),
        novel_theme: (v) => ['auto', 'dark', 'black', 'sepia', 'light', 'contraste', 'eink'].includes(v),
        novel_mode:  (v) => ['scroll', 'pages'].includes(v),
    };

    function exporterApparence() {
        const out = {};
        for (const cle of Object.keys(CHAMPS)) {
            const v = window.Storage?.getPref?.(cle);
            if (v !== undefined && v !== null && v !== '') out[cle] = v;
        }
        // `format` pour qu'un fichier d'une version future soit reconnu
        // comme tel au lieu d'être appliqué de travers.
        return { format: 'inko-apparence', version: 1, reglages: out };
    }

    /**
     * @returns {{appliques: string[], refuses: string[], erreur?: string}}
     * Les refus sont RENDUS, pas avalés : un réglage qui ne passe pas doit
     * se dire, sinon on cherche pourquoi la couleur n'a pas changé.
     *
     * L'import FUSIONNE, il ne remplace pas. Un fichier qui ne dit rien
     * de la typographie des romans laisse la sienne : importer l'apparence
     * de quelqu'un ne doit pas effacer en silence un réglage dont ce
     * fichier n'a jamais parlé. Un export complet, lui, porte tout ce qui
     * est posé — alors un aller-retour rend bien l'état d'origine.
     */
    function importerApparence(donnees) {
        if (!donnees || typeof donnees !== 'object' || Array.isArray(donnees)) {
            return { appliques: [], refuses: [], erreur: 'Ce fichier n’est pas une apparence Inko.' };
        }
        if (donnees.format !== 'inko-apparence') {
            return { appliques: [], refuses: [], erreur: 'Ce fichier n’est pas une apparence Inko.' };
        }
        if (donnees.version !== 1) {
            return { appliques: [], refuses: [], erreur: `Apparence en version ${donnees.version}, cette app lit la 1.` };
        }
        const r = donnees.reglages;
        if (!r || typeof r !== 'object' || Array.isArray(r)) {
            return { appliques: [], refuses: [], erreur: 'Le fichier ne contient aucun réglage.' };
        }
        const appliques = [], refuses = [];
        for (const [cle, val] of Object.entries(r)) {
            const valide = CHAMPS[cle];
            if (!valide || !valide(val)) { refuses.push(cle); continue; }
            window.Storage?.setPref?.(cle, val);
            appliques.push(cle);
        }
        // Les trois réglages de l'interface se voient tout de suite ; la
        // typographie des romans s'applique à l'ouverture d'un chapitre,
        // puisque c'est là qu'elle est lue.
        if (appliques.includes('theme')) apply(r.theme);
        if (appliques.includes('accent')) applyAccent(r.accent);
        if (appliques.includes('densite')) applyDensite(r.densite);
        if (appliques.includes('echelle')) applyEchelle(r.echelle);
        if (appliques.includes('encre')) applyEncre(r.encre);
        return { appliques, refuses };
    }

    // M45 : sur papier, toujours en clair. Un thème sombre imprimait du gris
    // très pâle sur du blanc. Vaut aussi pour Ctrl+P.
    let avantPapier = null;
    window.addEventListener('beforeprint', () => {
        const h = document.documentElement;
        if (avantPapier) return;
        avantPapier = h.getAttribute('data-theme') || 'light';
        if (avantPapier !== 'contrast') h.setAttribute('data-theme', 'light');
    });
    window.addEventListener('afterprint', () => {
        if (avantPapier) document.documentElement.setAttribute('data-theme', avantPapier);
        avantPapier = null;
    });

    window.Theme = {
        apply,
        poserPapier,
        exporterApparence,
        importerApparence,
        champsApparence: Object.keys(CHAMPS),
        applyAccent,
        setAccent(hex) {
            window.Storage?.setPref('accent', hex || '#c1531b');
            applyAccent(hex);
        },
        currentAccent() { return window.Storage?.getPref('accent') || '#c1531b'; },
        set(theme) {
            window.Storage?.setPref('theme', theme);
            apply(theme);
        },
        current() { return window.Storage?.getPref('theme') || 'light'; },
        applyDensite,
        applyEchelle,
        echelleEffective,
        echelles: ECHELLES.slice(),
        applyMouvement,
        applyEncre,
        applyDaltonisme,
        densites: DENSITES.slice(),
        currentDensite() { return window.Storage?.getPref('densite') || 'confortable'; },
    };
    // CPT-09 : le verrou de l'application. Décidé ICI, avant que la page ne
    // s'affiche : `data-verrou` masque tout (global.css) jusqu'à ce que
    // verrou.js ait vérifié le code. Même règle que verrou.js.
    (function verrouTot() {
        try {
            const c = JSON.parse(localStorage.getItem('inko_verrou') || 'null');
            if (!c || !c.hash) return;
            const ok = sessionStorage.getItem('inko_verrou_ok');
            const vu = +localStorage.getItem('inko_verrou_vu') || 0;
            const ferme = !ok || (!!vu && Date.now() - vu > Math.max((c.delai || 0) * 60000, 10000));
            if (ferme) document.documentElement.setAttribute('data-verrou', '');
            const s = document.createElement('script');
            s.src = 'assets/js/verrou.js';
            document.head.appendChild(s);
        } catch (e) { /* stockage refusé : pas de verrou possible */ }
    })();
})();
