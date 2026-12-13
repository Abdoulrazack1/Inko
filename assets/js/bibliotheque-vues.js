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
            <button type="button" class="lib-vue-x" data-vue-x="${i}" aria-label="Supprimer la vue ${v.nom}" title="Supprimer la vue">✕</button></span>`)}`;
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

    window.MHVues = { brancher, index, lettre, peindre, positions };
})();
