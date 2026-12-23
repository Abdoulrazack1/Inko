// bibliotheque-vues.js — retrouver vite : vues enregistrées (BIB-04), index A→Z (BIB-13).
(function () {
    'use strict';

    // ── Les vues ────────────────────────────────────────────
    // L'adresse de la page porte déjà tri et filtres : une vue est cette
    // adresse, plus la catégorie ouverte, plus un nom.
    const CLE = 'lib_vues', MAX = 12;
    function lire() {
        let l = window.Storage?.getPref?.(CLE);
        try { l = typeof l === 'string' ? JSON.parse(l) : l; } catch (e) { l = null; }
        return (Array.isArray(l) ? l : []).filter((v) => v && typeof v.nom === 'string' && typeof v.q === 'string').slice(0, MAX);
    }
    function ecrire(l) {
        const s = JSON.stringify(l);
        window.Storage.setPref(CLE, s);
        if (window.API?.isLoggedIn?.()) window.API.me.saveSettings({ [CLE]: s }).catch(() => { /* l'appareil la garde */ });
    }
    function ouvrir(v) {
        window.Storage.setPref('libCatTab', v.cat || '__all');
        // Sans paramètre, la page reprendrait les derniers réglages en date.
        location.href = 'bibliotheque.html?' + (new URLSearchParams(v.q).toString() || 'tri=recent');
    }
    const courante = () => ({ q: location.search.replace(/^\?/, ''), cat: window.Storage?.getPref?.('libCatTab') || '__all' });

    function peindre() {
        const zone = document.getElementById('libVues');
        if (!zone) return;
        const vues = lire(), ici = courante(), MH = window.MH;
        zone.hidden = !vues.length;
        zone.innerHTML = MH.html`${vues.map((v, i) => MH.html`<span class="lib-vue">
            <button type="button" class="lib2-chip ${v.q === ici.q && (v.cat || '__all') === ici.cat ? 'on' : ''}" data-vue="${i}">${v.nom}</button>
            <button type="button" class="lib-vue-x" data-vue-x="${i}" aria-label="Supprimer la vue ${v.nom}" title="Supprimer la vue">${MH.brut(MH.icon('fermer', 14))}</button></span>`)}`;
    }
    async function enregistrer() {
        const MH = window.MH, vues = lire();
        if (vues.length >= MAX) { MH.toast?.(`${MAX} vues au plus : supprimes-en une d’abord`); return; }
        const nom = ((await MH.prompt('Tri, filtres et catégorie actuels, sous un nom.', { title: 'Enregistrer cette vue', placeholder: 'Ex : À rattraper', okText: 'Enregistrer' })) || '').trim().slice(0, 40);
        if (!nom) return;
        ecrire([...vues.filter((v) => v.nom !== nom), { nom, ...courante() }]);
        peindre();
    }
    function brancher() {
        const zone = document.getElementById('libVues');
        document.getElementById('btnLibVue')?.addEventListener('click', enregistrer);
        zone?.addEventListener('click', (e) => {
            const b = e.target.closest('[data-vue]'), x = e.target.closest('[data-vue-x]'), vues = lire();
            if (b) { const v = vues[+b.dataset.vue]; if (v) ouvrir(v); return; }
            if (!x) return;
            const [ote] = vues.splice(+x.dataset.vueX, 1);
            if (!ote) return;
            ecrire(vues); peindre();
            window.MH.annuler?.(`Vue « ${ote.nom} » supprimée`, { surAnnulation: () => { ecrire([...lire(), ote]); peindre(); } });
        });
        peindre();
    }

    // ── L'index alphabétique ────────────────────────────────
    const lettre = (titre) => {
        const c = String(titre || '').trim().normalize('NFD').charAt(0).toUpperCase();
        return c >= 'A' && c <= 'Z' ? c : '#';
    };
    /** Première position de chaque lettre, hors séries épinglées (elles sont en tête quel que soit leur titre). */
    function positions(liste, estEpingle) {
        const m = new Map();
        liste.forEach((f, i) => { const l = lettre(f.title); if (!estEpingle(f) && !m.has(l)) m.set(l, i); });
        return m;
    }
    /** @param {{ liste: any[], actif: boolean, estEpingle: (f: any) => boolean, aller: (i: number) => void }} o */
    function index(o) {
        const el = document.getElementById('libIndex');
        if (!el) return;
        const m = o.actif && o.liste.length > 30 ? positions(o.liste, o.estEpingle) : new Map();
        el.hidden = m.size < 3;
        if (el.hidden) { el.replaceChildren(); return; }
        el.innerHTML = window.MH.html`${[...m.keys()].map((l) => window.MH.html`<button type="button" data-lettre="${l}" aria-label="${l === '#' ? 'Aller aux autres titres' : 'Aller à la lettre ' + l}">${l}</button>`)}`;
        el.onclick = (e) => { const b = e.target.closest('[data-lettre]'); if (b) o.aller(m.get(b.dataset.lettre)); };
    }

    // ── Tenir sa place ──────────────────────────────────────
    // Les cartes hors écran ont une hauteur ESTIMÉE (content-visibility) : en
    // arrivant, celles du dessus se mesurent et la cible glisse. Une position en
    // pixels ne vaut donc rien ; on vise une CARTE, jusqu'à ce que plus rien ne
    // bouge, et on la recherche à chaque fois : la grille peut être redessinée.
    const carteDe = (id) => [...document.querySelectorAll('#libGrid .lib2-card')].find((c) => c.dataset.mangaId === id);
    let visee = 0, cible = null;
    function tenir(id, haut) {
        const jeton = ++visee;
        cible = { id, haut };
        let reste = 40, stable = 0;
        const lacher = () => { visee++; cible = null; };   // un geste de l'utilisateur prime
        ['wheel', 'touchmove', 'keydown'].forEach((ev) => window.addEventListener(ev, lacher, { once: true, passive: true }));
        (function viser() {
            if (jeton !== visee) return;
            const c = carteDe(id);
            if (!c) return;
            const ecart = c.getBoundingClientRect().top - haut;
            if (Math.abs(ecart) >= 1) window.scrollBy({ top: ecart, behavior: 'instant' });   // la feuille de style demande un défilement doux
            stable = Math.abs(ecart) < 1 ? stable + 1 : 0;
            if (--reste && stable < 6) requestAnimationFrame(viser); else cible = null;
        })();
    }
    /** La première carte visible, et le focus s'il est dans la grille. */
    function ancre() {
        const actif = document.activeElement?.closest?.('#libGrid .lib2-card')?.dataset.mangaId;
        if (cible) return { ...cible, actif };   // on était en train d'y aller
        if (window.scrollY < 40) return { actif };
        for (const c of document.querySelectorAll('#libGrid .lib2-card')) {
            const r = c.getBoundingClientRect();
            if (r.top >= 0 && r.top < window.innerHeight) return { id: c.dataset.mangaId, haut: r.top, actif };
        }
        return { actif };
    }
    function reprendre(a) {
        if (a.actif) carteDe(a.actif)?.focus({ preventScroll: true });
        if (a.id) tenir(a.id, a.haut);
    }
    const viserCarte = (id) => tenir(id, Math.round(window.innerHeight / 4));

    window.MHVues = { ancre, reprendre, viserCarte, brancher, index, lettre, peindre, positions };
})();
