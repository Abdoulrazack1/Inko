// lecteur-reglages.js — application des réglages, minuteur, nuit progressive, orientation, veille de l’écran
//
// Sorti de chapitre.js (ARC-02). `L` est l'état du lecteur ; seules
// les variables dotées d'un `set` dans chapitre.js peuvent être modifiées d'ici.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.reglages = function (L) {
    'use strict';

    // ── Minuteur de lecture (« encore 20 minutes ») ──
    // Deux défauts dans la première version :
    //   · le minuteur vivait dans la page. Changer de chapitre recharge le
    //     lecteur : il était perdu. « Encore 20 minutes » sur des chapitres de
    //     8 minutes ne se déclenchait donc JAMAIS ;
    //   · à l'échéance, un voile plein écran tombait au milieu d'une planche,
    //     parfois au milieu d'une bulle.
    // L'échéance est désormais notée pour la session (sessionStorage : un
    // nouvel onglet demain n'hérite pas d'un minuteur d'hier), et le rappel
    // attend la FIN DU CHAPITRE — le moment naturel pour s'arrêter. Il est
    // discret (un encart, pas un voile) et l'enchaînement automatique vers le
    // chapitre suivant est suspendu : c'est lui qui faisait « encore un ».
    const CLE_MINUTEUR = 'inko_minuteur';
    function lireMinuteur() {
        try { const m = JSON.parse(sessionStorage.getItem(CLE_MINUTEUR) || 'null'); return m && m.fin > 0 ? m : null; }
        catch (e) { return null; }
    }
    function ecrireMinuteur(m) {
        try { m ? sessionStorage.setItem(CLE_MINUTEUR, JSON.stringify(m)) : sessionStorage.removeItem(CLE_MINUTEUR); }
        catch (e) { /* stockage bloqué : le minuteur vit au moins jusqu'au chapitre suivant */ }
    }
    function armerMinuteur(m, auChargement) {
        if (L.sleepTimerId) { clearTimeout(L.sleepTimerId); L.sleepTimerId = null; }
        L.sleepEchu = false;
        if (!m) { L.sleepMins = 0; return; }
        L.sleepMins = m.mins;
        const reste = m.fin - Date.now();
        if (reste > 0) { L.sleepTimerId = setTimeout(triggerSleep, reste); return; }
        // Échu pendant qu'on changeait de chapitre : on est au début d'un
        // chapitre, c'est déjà un bon moment pour le dire.
        if (auChargement) { L.sleepEchu = true; afficherRappelMinuteur(true); }
        else triggerSleep();
    }
    function setSleepTimer(mins) {
        mins = +mins || 0;
        const m = mins > 0 ? { mins, fin: Date.now() + mins * 60 * 1000 } : null;
        ecrireMinuteur(m);
        armerMinuteur(m);
        document.getElementById('sleepRappel')?.remove();
        MH.toast?.(m ? `Minuteur réglé : rappel à la fin du chapitre après ${mins} min` : 'Minuteur désactivé');
    }
    function triggerSleep() {
        L.sleepTimerId = null;
        L.sleepEchu = true;
        L.annulerEnchainement();   // pas de « chapitre suivant » automatique une fois l'heure passée
        if (L.totalPages && L.currentPage >= L.totalPages) afficherRappelMinuteur();
        // Sinon : updateUIPage l'affichera en arrivant à la dernière page.
    }
    function afficherRappelMinuteur(entreDeux) {
        if (document.getElementById('sleepRappel')) return;
        const mins = L.sleepMins;
        ecrireMinuteur(null);
        L.sleepMins = 0;
        if (L.autoTimer) L.stopAutoScroll();
        const el = document.createElement('div');
        el.id = 'sleepRappel';
        el.setAttribute('role', 'status');
        el.className = 'rappel-minuteur';
        el.innerHTML = `${MH.icon('moon', 22)}
            <p><strong>${mins ? `Tes ${mins} minutes sont passées.` : 'Le temps prévu est passé.'}</strong> <span>${entreDeux ? 'Entre deux chapitres' : 'Fin de chapitre'} : un bon moment pour t'arrêter.</span></p>
            <button class="btn btn-ghost btn-sm" id="sleepEncore">Encore 10 min</button>
            <a class="btn btn-primary btn-sm" href="accueil.html">Arrêter</a>`;
        document.body.appendChild(el);
        el.querySelector('#sleepEncore').onclick = () => { el.remove(); setSleepTimer(10); };
    }

    // ── Réglages lecteur : application + panneau ──
    function applyReaderSettings() {
        const wrap = document.getElementById('readerViewerWrap');
        if (wrap) {
            wrap.style.background = L.READER_BG[L.rs.bg] || L.READER_BG.dark;
            wrap.classList.toggle('reader-onlight', L.rs.bg === 'light' || L.rs.bg === 'sepia');
            wrap.classList.remove('fit-width', 'fit-height', 'fit-original');
            wrap.classList.add('fit-' + L.rs.fit);
        }
        appliquerPaysage();
        let dim = document.getElementById('readerDim');
        if (!dim) {
            dim = document.createElement('div');
            dim.id = 'readerDim';
            dim.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;background:#000;pointer-events:none;z-index:75;transition:opacity var(--transition)';
            document.body.appendChild(dim);
        }
        // La nuit progressive ne remplace pas les curseurs : elle ne peut que
        // les renforcer. Un réglage manuel plus fort qu'elle reste gagnant.
        const nuit = L.rs.nuitAuto === '1' ? nuitProgressive(new Date()) : { chaleur: 0, assombri: 0 };
        const luminosite = Math.min(L.rs.brightness, 100 - nuit.assombri);
        const chaleur = Math.max(+L.rs.warm || 0, nuit.chaleur);
        dim.style.opacity = String(Math.max(0, (100 - luminosite) / 100 * 0.72));

        // Filtre confort des yeux (lumière chaude type f.lux)
        let warm = document.getElementById('readerWarm');
        if (!warm) {
            warm = document.createElement('div');
            warm.id = 'readerWarm';
            warm.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;background:#ff8a1e;pointer-events:none;z-index:76;mix-blend-mode:multiply;transition:opacity var(--transition)';
            document.body.appendChild(warm);
        }
        L.appliquerFiltres();
        L.majHeure();
        warm.style.opacity = String(Math.max(0, Math.min(0.6, chaleur / 100 * 0.6)));
        const note = document.getElementById('rsNuitNote');
        if (note) note.textContent = L.rs.nuitAuto !== '1' ? ''
            : (nuit.chaleur ? `En ce moment : chaleur ${nuit.chaleur} %, luminosité −${nuit.assombri} %` : 'En ce moment : rien (de jour)');
    }

    // ── Nuit progressive ─────────────────────────────────────
    // Les curseurs « luminosité » et « lumière chaude » sont réglés une fois,
    // de jour ou de nuit, et restent faux le reste du temps : trop sombres à
    // midi, trop blancs à minuit. La nuit progressive suit l'heure locale :
    // rien jusqu'à 20 h, une montée douce jusqu'à 23 h, le plein la nuit, puis
    // une redescente de 5 h à 7 h. Linéaire et réévaluée chaque minute : le
    // changement ne se voit jamais d'un coup.
    const NUIT_CHALEUR_MAX = 50, NUIT_ASSOMBRI_MAX = 20;   // en %
    function nuitProgressive(date) {
        const h = date.getHours() + date.getMinutes() / 60;
        let t;
        if (h >= 23 || h < 5) t = 1;
        else if (h >= 20) t = (h - 20) / 3;
        else if (h >= 5 && h < 7) t = 1 - (h - 5) / 2;
        else t = 0;
        return { chaleur: Math.round(NUIT_CHALEUR_MAX * t), assombri: Math.round(NUIT_ASSOMBRI_MAX * t) };
    }

    function saveReaderSetting(key, val, doRerender) {
        L.rs[key] = val;
        L.enregistrerReglage(key, val);
        applyReaderSettings();
        if (key === 'orientation') appliquerOrientation();
        if (doRerender) L.rerender();
    }

    // ── IX.8 : verrouillage d'orientation ───────────────────
    // Une rotation involontaire — on se retourne dans son lit — recompose la
    // planche et fait perdre sa place. Le verrou n'est appliqué QUE dans le
    // lecteur, et relâché en le quittant : verrouiller toute l'application
    // pour un confort de lecture serait un effet de bord que personne ne
    // relierait à ce réglage.
    function appliquerOrientation() {
        if (!window.INKO_NATIF) return;
        window.INKO_NATIF.orientation(L.rs.orientation === 'libre' ? null : L.rs.orientation);
    }

    // ── IX.8 : double page automatique en paysage ───────────
    // Deux planches côte à côte ne tiennent qu'en paysage ; en portrait elles
    // deviennent deux timbres. Basculer à la main à chaque rotation est
    // précisément le genre de geste qu'on cesse de faire au bout de deux
    // jours, et le réglage reste alors sur la mauvaise valeur.
    //
    // Deux garde-fous :
    //   · le mode DÉFILEMENT n'est jamais touché — c'est celui des webtoons,
    //     où la double page n'a aucun sens ;
    //   · un changement de mode FAIT À LA MAIN désarme la bascule pour la
    //     session. Sans ça, on remettrait « page » en paysage et l'automatisme
    //     le rebasculerait aussitôt : l'utilisateur perdrait la main sur son
    //     propre lecteur.
    //
    // Le critère est le format RÉEL des planches, pas l'orientation de la
    // fenêtre. « Paysage » n'en était qu'une approximation, fausse dans les
    // deux sens. Mesuré : une fenêtre de bureau de 1100 × 1000 est en
    // paysage, mais deux planches de manga (0,7 de large pour 1 de haut) y
    // s'affichent à 627 + 627 px dans 1100 : la planche double déborde. On
    // passe donc en double quand deux planches côte à côte tiennent dans la
    // largeur à pleine hauteur (2 % de tolérance). Tant qu'aucune planche
    // n'est mesurée, on suppose le format typique (RATIO_DEFAUT) plutôt que
    // l'orientation : basculer en double puis revenir aussitôt clignoterait.
    const DOUBLE_HAUTEUR_MIN = 0.98;
    /** Largeur / hauteur typique (médiane) des planches simples mesurées, ou null. */
    function formatPlanches(ratios) {
        const lh = ratios.map(r => 1 / r).filter(x => x > 0 && x <= 1.2).sort((a, b) => a - b);
        return lh.length ? lh[Math.floor(lh.length / 2)] : null;
    }
    function doubleTient(largeur, hauteur, ratios) {
        if (!largeur || !hauteur) return false;
        const f = formatPlanches(ratios) || 1 / L.RATIO_DEFAUT;
        return largeur / (2 * f * hauteur) >= DOUBLE_HAUTEUR_MIN;
    }
    /** UXD-20 : une tablette, l'écran qu'on tourne pour ouvrir le livre à plat. */
    function estTablette() {
        return !!window.matchMedia?.('(hover: none)').matches && Math.min(window.screen.width, window.screen.height) >= 700;
    }
    /**
     * UXD-20 : téléphone couché. La page entière y tiendrait sur 270 px de
     * large ; ajustée à la hauteur, elle prend plutôt la largeur et se lit en
     * descendant (`tourner` dans chapitre.js).
     */
    function appliquerPaysage() {
        const couche = !!window.matchMedia?.('(hover: none) and (orientation: landscape) and (max-height: 500px)').matches;
        document.body.classList.toggle('lecteur-paysage', couche && L.rs.paysage !== '0' && L.rs.fit === 'height' && L.readMode === 'page');
    }
    function ratiosConnus() { return formatPlanches([...L.pageRatios.values()]) !== null; }
    function surRotation() {
        basculerDouble();
        appliquerPaysage();
    }
    function basculerDouble() {
        if (L.rs.autoDouble !== '1' || L.autoDoubleDesarme) return;
        if (L.readMode === 'scroll') return;
        const zone = document.getElementById('readerPagesArea');
        const largeur = zone?.clientWidth || window.innerWidth;
        const hauteur = window.innerHeight - Math.max(0, zone?.getBoundingClientRect().top || 0);
        const voulu = doubleTient(largeur, hauteur, [...L.pageRatios.values()]) ? 'double' : 'page';
        if (L.readMode === voulu) return;
        L.readMode = voulu;
        if (voulu === 'double') L.doubleBase = L.currentPage;
        L.renderModebar();
        L.rerender();
    }

    // ── Mode immersif (masque l'interface pour une lecture sans distraction) ──
    function toggleImmersive() {
        const on = document.body.classList.toggle('reader-immersive');
        const btn = document.getElementById('btnImmersive');
        if (btn) btn.classList.toggle('on', on);
        MH.toast?.(on ? 'Mode immersif — I ou Échap pour quitter' : 'Interface affichée');
    }

    // ── Garder l'écran allumé pendant la lecture (Wake Lock) ──
    let wakeLock = null;
    async function requestWakeLock() {
        try {
            if ('wakeLock' in navigator) {
                wakeLock = await navigator.wakeLock.request('screen');
                wakeLock.addEventListener?.('release', () => { wakeLock = null; });
            }
        } catch (e) { /* refusé ou non supporté : sans gravité */ }
    }
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && !wakeLock) requestWakeLock();
    });

    return { afficherRappelMinuteur, appliquerOrientation, applyReaderSettings, appliquerPaysage, armerMinuteur, estTablette, formatPlanches, lireMinuteur, ratiosConnus, requestWakeLock, saveReaderSetting, setSleepTimer, surRotation, toggleImmersive };
};
