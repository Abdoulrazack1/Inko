// planches-fichier.js — lire un CBZ ou un PDF importé page par page (M38)
//
// Un fichier à soi ne savait que défiler. Ici : une page ou deux à l'écran, le
// sens de lecture, les touches et les gestes. Chargé par localreader.js pour
// les planches seulement ; un livre en texte n'en a pas besoin.
(function () {
    'use strict';
    const CLE = 'fichiers_vue', MAX = 200;
    const dessin = (corps) => `<svg viewBox="0 0 44 32" width="44" height="32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${corps}</svg>`;
    const deux = '<rect x="3" y="3" width="17" height="26" rx="2"/><rect x="24" y="3" width="17" height="26" rx="2"/>';
    const MODES = [
        ['scroll', 'Défilement', dessin('<path d="M13 1v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V1M13 31v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5"/><path d="M22 11v9m-4-4 4 4 4-4"/>')],
        ['page', 'Une page', dessin('<rect x="13" y="2" width="18" height="28" rx="2"/>')],
        ['double', 'Deux pages', dessin('<rect x="3" y="3" width="19" height="26" rx="2"/><rect x="22" y="3" width="19" height="26" rx="2"/>')],
    ];
    const SENS = [
        ['ltr', 'Vers la droite', dessin(deux + '<path d="M8 16h27m-5-5 5 5-5 5"/>')],
        ['rtl', 'Vers la gauche', dessin(deux + '<path d="M36 16H9m5-5-5 5 5 5"/>')],
    ];

    /** Les choix, fichier par fichier : un manga se lit vers la gauche, une BD vers la droite. */
    function toutes() { try { return JSON.parse(window.Storage?.getPref(CLE) || '{}') || {}; } catch (e) { return {}; } }
    function choixDe(id) {
        const v = toutes()[id] || {};
        return { mode: MODES.some(([m]) => m === v.mode) ? v.mode : 'scroll', sens: v.sens === 'rtl' ? 'rtl' : 'ltr' };
    }
    function garder(id, vue) {
        const t = toutes();
        delete t[id];   // remis en dernier : ce sont les plus anciens qui partent
        t[id] = vue;
        const cles = Object.keys(t);
        cles.slice(0, Math.max(0, cles.length - MAX)).forEach((c) => delete t[c]);
        window.Storage?.setPref(CLE, JSON.stringify(t));
    }

    /** Les pages montrées ensemble. La première, une couverture, reste seule. */
    function ensemble(i, total, mode) {
        if (mode !== 'double' || i === 0) return [i];
        const a = i % 2 ? i : i - 1;
        return a + 1 < total ? [a, a + 1] : [a];
    }

    /**
     * @param {object} o
     * @param {HTMLElement} o.cont  ses enfants sont les pages, dans l'ordre
     * @param {string} o.id  le fichier
     * @param {number} o.depart
     * @param {(i: number) => void} o.surPage  la page a changé (mode page ou double)
     */
    function creer({ cont, id, depart, surPage }) {
        const vue = choixDe(id), pages = () => cont.children, total = () => cont.children.length;
        let i = depart || 0;
        const tournee = () => vue.mode !== 'scroll';

        function montrer(n) {
            i = Math.max(0, Math.min(total() - 1, n));
            const ici = ensemble(i, total(), vue.mode);
            i = ici[0];
            for (let k = 0; k < total(); k++) pages()[k].classList.toggle('en-vue', ici.includes(k));
            cont.scrollTop = 0;
            surPage(i);
        }
        function tourner(pas) {
            const ici = ensemble(i, total(), vue.mode), cible = pas > 0 ? ici[ici.length - 1] + 1 : ici[0] - 1;
            if (cible < 0) return;
            if (cible >= total()) { window.MH.toast?.('C’est la dernière page.'); return; }
            montrer(cible);
        }
        /** Un geste vers un côté de l'écran : ce qu'il veut dire dépend du sens de lecture. */
        const versCote = (cote) => tourner(vue.sens === 'rtl' ? -cote : cote);
        /** La page en haut de l'écran, quand on défile. */
        function enHaut() {
            if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) return total() - 1;   // tout en bas, la dernière page n'atteint pas le haut
            const l = [...pages()], k = l.findIndex((p) => p.getBoundingClientRect().bottom > 80);
            return k < 0 ? l.length - 1 : k;
        }
        function aller(n) {
            if (tournee()) montrer(n);
            else pages()[Math.max(0, Math.min(total() - 1, n))]?.scrollIntoView({ block: 'start' });
        }
        function appliquer(n) {
            cont.dataset.mode = vue.mode;
            cont.dataset.sens = vue.sens;
            document.body.classList.toggle('planches-tournees', tournee());
            if (tournee()) montrer(n);
            else { [...pages()].forEach((p) => p.classList.remove('en-vue')); aller(n); }
        }
        function changer(cle, valeur) {
            const n = tournee() ? i : enHaut();
            vue[cle] = valeur;
            garder(id, vue);
            appliquer(n);
        }

        // ── Souris et doigt ──
        cont.addEventListener('click', (e) => {
            if (!tournee() || e.pointerType !== 'mouse') return;   // au doigt : barre-lecteur.js, qui garde le centre pour les barres
            versCote(e.clientX < window.innerWidth / 2 ? -1 : 1);
        });
        let x0 = null, y0 = 0;
        cont.addEventListener('touchstart', (e) => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; }, { passive: true });
        cont.addEventListener('touchend', (e) => {
            if (x0 === null || !tournee()) return;
            const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
            x0 = null;
            if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) versCote(dx < 0 ? 1 : -1);
        }, { passive: true });

        // ── Clavier ──
        document.addEventListener('keydown', (e) => {
            if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
            if (e.key === 'Escape') { fermer(); return; }
            // Un bouton garde sa touche Espace et sa touche Entrée ; le panneau ouvert, ses flèches.
            if (e.target.closest?.('#lrVue') || (/^( |Enter)$/.test(e.key) && e.target.closest?.('a, button'))) return;
            const touche = window.MHTouches ? window.MHTouches.canonique(e.key, 'images') : e.key.toLowerCase();
            const gestes = { f: pleinEcran, s: basculer, ArrowRight: () => (tournee() ? versCote(1) : aller(enHaut() + 1)), ArrowLeft: () => (tournee() ? versCote(-1) : aller(enHaut() - 1)) };
            if (tournee()) Object.assign(gestes, {
                ArrowDown: () => tourner(1), PageDown: () => tourner(1), ' ': () => tourner(e.shiftKey ? -1 : 1),
                ArrowUp: () => tourner(-1), PageUp: () => tourner(-1), Home: () => montrer(0), End: () => montrer(total() - 1),
            });
            if (!gestes[touche]) return;
            e.preventDefault();
            gestes[touche]();
        });
        function pleinEcran() {
            const p = document.fullscreenElement ? document.exitFullscreen?.() : document.documentElement.requestFullscreen?.();
            p?.catch?.(() => window.MH.toast?.('Le plein écran n’est pas permis ici.'));
        }

        // ── Le panneau, avec les pièces des deux autres lecteurs ──
        let fermer = () => {};
        const rubrique = (cle, nom, options) => `<div class="rs-rubrique"><span class="rs-nom" id="lvNom-${cle}">${nom}</span>
            <div class="rs-seg rs-seg--dessin" data-key="${cle}" role="group" aria-labelledby="lvNom-${cle}">${options.map(([v, l, d]) =>
        `<button type="button" data-val="${v}" class="${vue[cle] === v ? 'on' : ''}" aria-pressed="${vue[cle] === v}">${d}<span>${l}</span></button>`).join('')}</div></div>`;
        function basculer() {
            if (document.getElementById('lrVue')) { fermer(); return; }
            const p = document.createElement('div');
            p.id = 'lrVue';
            p.className = 'reader-settings-pop';
            p.setAttribute('role', 'dialog');
            p.setAttribute('aria-labelledby', 'lvTitre');
            p.innerHTML = `<div class="rs-tete"><h2 id="lvTitre">Réglages de lecture</h2>
                    <button type="button" class="rs-close" aria-label="Fermer les réglages de lecture"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
                <div class="rs-corps">${rubrique('mode', 'Affichage', MODES)}${rubrique('sens', 'Sens de lecture', SENS)}
                    <p class="rs-note">Gardé pour ce fichier.</p>
                    <section class="rs-groupe rs-touches"><h3>Au clavier</h3><dl>
                        <div><dt><kbd>←</kbd><kbd>→</kbd></dt><dd>Tourner la page</dd></div><div><dt><kbd>Espace</kbd></dt><dd>Page suivante</dd></div>
                        <div><dt><kbd>F</kbd></dt><dd>Plein écran</dd></div><div><dt><kbd>S</kbd></dt><dd>Réglages</dd></div></dl></section></div>`;
            document.body.appendChild(p);
            const avant = /** @type {HTMLElement|null} */ (document.activeElement);
            p.tabIndex = -1;
            p.focus({ preventScroll: true });
            const retirer = () => {
                const dedans = p.contains(document.activeElement);
                p.remove();
                if (dedans && avant?.isConnected) avant.focus({ preventScroll: true });
            };
            fermer = window.MH.surcouche ? window.MH.surcouche(retirer) : retirer;
            p.querySelector('.rs-close').addEventListener('click', () => fermer());
            p.addEventListener('click', (e) => {
                const b = e.target.closest('.rs-seg button'), cle = b?.parentElement.dataset.key;
                if (!b || vue[cle] === b.dataset.val) return;
                [...b.parentElement.children].forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
                changer(cle, b.dataset.val);
            });
        }

        appliquer(i);
        return { tournee, versCote, aller, basculer };
    }

    window.MHPlanches = { creer, ensemble, choixDe };
})();
