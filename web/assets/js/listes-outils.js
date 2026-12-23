// listes-outils.js — PAGE-06 : chercher, trier, dupliquer et fusionner ses listes ;
// UXD-75 : ce qui dessine une liste par ses couvertures.
(function () {
    'use strict';

    const CLE = 'inko_listes_tri';
    // En dessous, tout tient à l'écran : un champ de recherche n'aiderait pas.
    const ASSEZ = 6;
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
                fusion.hidden = o.listes().length < 2;
                barre.hidden = o.listes().length < ASSEZ;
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
        const MH = window.MH;
        const { boite: form, fermer } = MH.fenetre(MH.html`<form class="mh-modal" role="dialog" aria-modal="true" aria-labelledby="fusionTitre">
            <div class="mh-modal-title" id="fusionTitre">Fusionner des listes</div>
            <p class="mh-modal-msg">Une nouvelle liste réunit les titres, sans doublon. Tes listes d'origine ne changent pas.</p>
            <div class="fusion-listes">${o.listes().map((l) => MH.html`<label class="list-modal-check"><input type="checkbox" value="${l.id}"> <span>${l.name} (${(l.items || []).length})</span></label>`)}</div>
            <label class="list-modal-label" for="fusionNom">Nom de la nouvelle liste</label>
            <input type="text" id="fusionNom" class="list-modal-input" maxlength="100">
            <div class="mh-modal-actions"><button type="button" class="mh-modal-btn ghost" data-annuler>Annuler</button>
                <button type="submit" class="mh-modal-btn primary" disabled>Fusionner</button></div></form>`);
        const nom = form.querySelector('#fusionNom'), ok = form.querySelector('[type=submit]');
        const choisies = () => [...form.querySelectorAll('input[type=checkbox]:checked')].map((c) => +c.value);
        let libre = true;   // tant qu'on n'a rien écrit, le nom suit le choix
        nom.addEventListener('input', () => { libre = !nom.value; ok.disabled = choisies().length < 2 || !nom.value.trim(); });
        form.addEventListener('change', () => {
            const ids = choisies();
            if (libre) nom.value = ids.map((i) => o.listes().find((l) => l.id === i)?.name).join(' + ').slice(0, 100);
            ok.disabled = ids.length < 2 || !nom.value.trim();
        });
        form.querySelector('[data-annuler]').addEventListener('click', () => fermer());
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            ok.disabled = true;
            try { await window.API.me.copierListes(choisies(), nom.value.trim()); fermer(); MH.toast?.('Listes fusionnées'); o.recharger(); } catch (err) { ok.disabled = false; MH.toastErreur(err); }
        });
    }

    /** Les premières couvertures, tenues en main ; la première est au milieu. */
    function pile(oeuvres) {
        const MH = window.MH, lot = (oeuvres || []).slice(0, 5), milieu = (lot.length - 1) / 2;
        // Du centre vers les bords : 0, -1, +1, -2, +2 (ou -½, +½ quand il y en a deux).
        const rangs = lot.map((_, i) => i - milieu).sort((x, y) => Math.abs(x) - Math.abs(y) || x - y);
        return MH.html`${lot.map((o, i) => MH.html`<span class="ls-couv ev-carte" style="${`--ev-rang:${rangs[i]};--ev-plan:${5 - i}`}"><img src="${MH.brut(MH.cover(o.cover, MH.placeholderCover(o.id)))}" alt="" loading="lazy" data-repli="${MH.brut(MH.placeholderCover(o.id))}"></span>`)}`;
    }

    /** « 9 séries », « 1 série », « Vide ». */
    const compte = (n) => (n > 1 ? `${n} séries` : n ? '1 série' : 'Vide');

    /**
     * Une liste : son nom, une ligne de faits, ses couvertures en éventail et
     * « ⋯ ». Sans couverture, le signe du faisceau à la place.
     * @param {{ id: any, href: string, nom: string, texte?: string, faits: string[], oeuvres: any[] }} l
     */
    function carte(l) {
        const MH = window.MH, vide = !l.oeuvres.length;
        return MH.html`<li class="list-card${vide ? ' signe-genre' : ''}" data-list-id="${String(l.id)}"${vide ? MH.brut(' data-signe="束" style="--genre-h:170"') : ''}>
            <a class="list-card-pile" href="${l.href}" tabindex="-1" aria-hidden="true"><span class="eventail">${pile(l.oeuvres)}</span></a>
            <div class="list-card-texte"><a class="list-card-title" href="${l.href}">${l.nom}</a>
                <p class="list-card-faits">${l.faits.map((f, i) => MH.html`${i ? ' · ' : ''}<span>${f}</span>`)}</p>
                ${l.texte ? MH.html`<p class="list-card-desc">${l.texte}</p>` : ''}</div>
            <button type="button" class="df-plus" aria-haspopup="menu" aria-label="Actions sur « ${l.nom} »">${MH.brut(MH.icon('points', 20))}</button></li>`;
    }
    /** Chaque carte prend la couleur de sa première couverture. */
    function teinter(grille) {
        for (const c of grille.querySelectorAll('.list-card')) window.MHCouleur?.teinter(c, c.querySelector('.ls-couv img'));
    }

    window.MHListes = { brancher, choisir, dupliquer, carte, compte, teinter };
})();
