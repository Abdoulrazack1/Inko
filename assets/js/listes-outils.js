// listes-outils.js — PAGE-06 : chercher, trier, dupliquer et fusionner ses listes.
(function () {
    'use strict';

    const CLE = 'inko_listes_tri';
    const plier = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const TRIS = {
        recentes: (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
        nom: (a, b) => String(a.name).localeCompare(String(b.name), undefined, { sensitivity: 'base', numeric: true }),
        taille: (a, b) => (b.items || []).length - (a.items || []).length,
    };

    /** Cherche dans le nom, la description et les titres contenus. */
    function choisir(listes, { texte = '', tri = 'recentes' } = {}) {
        const q = plier(texte.trim());
        return listes
            .filter((l) => !q || plier(l.name).includes(q) || plier(l.description).includes(q) || (l.items || []).some((i) => plier(i.title).includes(q)))
            .sort(TRIS[tri] || TRIS.recentes);
    }

    /** @param {{ listes: () => any[], peindre: () => void, recharger: () => void }} o */
    function brancher(o) {
        const barre = document.getElementById('listsOutils'), champ = document.getElementById('listsRecherche'),
            tri = document.getElementById('listsTri'), fusion = document.getElementById('btnFusionner');
        try { tri.value = localStorage.getItem(CLE) || 'recentes'; } catch (e) { /* stockage refusé */ }
        if (!tri.value) tri.value = 'recentes';
        champ.addEventListener('input', o.peindre);
        tri.addEventListener('change', () => { try { localStorage.setItem(CLE, tri.value); } catch (e) { /* idem */ } o.peindre(); });
        fusion.addEventListener('click', () => fusionner(o));
        return {
            visibles: () => {
                barre.hidden = o.listes().length < 2;
                return choisir(o.listes(), { texte: barre.hidden ? '' : champ.value, tri: tri.value });
            },
        };
    }

    async function dupliquer(l) {
        await window.API.me.copierListes([l.id], `${l.name} (copie)`.slice(0, 100));
        window.MH.toast?.('Liste dupliquée');
    }

    // Les listes d'origine restent : on en crée une nouvelle, sans doublon.
    function fusionner(o) {
        const MH = window.MH, veil = document.createElement('div');
        veil.className = 'mh-modal-veil';
        veil.innerHTML = MH.html`<form class="mh-modal" role="dialog" aria-modal="true" aria-labelledby="fusionTitre">
            <div class="mh-modal-title" id="fusionTitre">Fusionner des listes</div>
            <p class="mh-modal-msg">Une nouvelle liste réunit les titres, sans doublon. Tes listes d'origine ne changent pas.</p>
            <div class="lp-lists">${o.listes().map((l) => MH.html`<label class="list-modal-check"><input type="checkbox" value="${l.id}"> <span>${l.name} (${(l.items || []).length})</span></label>`)}</div>
            <label class="list-modal-label" for="fusionNom">Nom de la nouvelle liste</label>
            <input type="text" id="fusionNom" class="list-modal-input" maxlength="100">
            <div class="mh-modal-actions"><button type="button" class="mh-modal-btn ghost" data-annuler>Annuler</button>
                <button type="submit" class="mh-modal-btn primary" disabled>Fusionner</button></div></form>`;
        document.body.appendChild(veil);
        const form = veil.querySelector('form'), nom = form.querySelector('#fusionNom'), ok = form.querySelector('[type=submit]');
        const choisies = () => [...form.querySelectorAll('input[type=checkbox]:checked')].map((c) => +c.value);
        let libre = true;   // tant qu'on n'a rien écrit, le nom suit le choix
        const fermer = () => { liberer(); veil.remove(); };
        const liberer = MH.piegerFocus?.(form, { surEchap: () => fermer() }) || (() => {});
        nom.addEventListener('input', () => { libre = !nom.value; ok.disabled = choisies().length < 2 || !nom.value.trim(); });
        form.addEventListener('change', () => {
            const ids = choisies();
            if (libre) nom.value = ids.map((i) => o.listes().find((l) => l.id === i)?.name).join(' + ').slice(0, 100);
            ok.disabled = ids.length < 2 || !nom.value.trim();
        });
        veil.addEventListener('click', (e) => { if (e.target === veil || e.target.closest('[data-annuler]')) fermer(); });
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            ok.disabled = true;
            try { await window.API.me.copierListes(choisies(), nom.value.trim()); fermer(); MH.toast?.('Listes fusionnées'); o.recharger(); } catch (err) { ok.disabled = false; MH.toastErreur(err); }
        });
    }

    window.MHListes = { brancher, choisir, dupliquer };
})();
