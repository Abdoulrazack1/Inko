// sagas.js — relier des séries, et savoir laquelle vient ensuite (BIB-15)
// ------------------------------------------------------------
// Une saga est un nom et un ordre posés sur des séries de la bibliothèque.
// Chargé à la demande par la fiche d'une série, la bibliothèque et la fin du
// lecteur ; la page porte rangees.css.
(function () {
    'use strict';
    const MH = window.MH;
    const STATUTS = { reading: 'En cours', completed: 'Terminé', planned: 'À lire', paused: 'En pause', dropped: 'Abandonné' };
    const coll = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
    const titreDe = (f) => f.perso?.title || f.title || f.mangaId;
    const couvDe = (f) => MH.cover(f.perso?.cover || f.cover, MH.placeholderCover(f.mangaId));
    const lien = (f) => `serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || '')}`;

    /** Les séries d'une saga, dans l'ordre de lecture. */
    const series = (favs, nom) => favs.filter((f) => nom && f.saga === nom)
        .sort((a, b) => (a.sagaRang ?? 999) - (b.sagaRang ?? 999) || coll.compare(titreDe(a), titreDe(b)));
    const noms = (favs) => [...new Set(favs.map((f) => f.saga).filter(Boolean))].sort(coll.compare);

    /** Ce qu'on lit après cette série : la suivante de la saga qu'on n'a pas finie ni laissée tomber. */
    function suivante(favs, id) {
        const moi = favs.find((f) => String(f.mangaId) === String(id));
        if (!moi?.saga) return null;
        const l = series(favs, moi.saga);
        return l.slice(l.indexOf(moi) + 1).find((f) => !['completed', 'dropped'].includes(f.status)) || null;
    }

    /** Un nom de départ : ce que les titres ont en commun, sinon le premier. */
    function nomPropose(liste) {
        const mots = liste.map((f) => titreDe(f).split(/\s+/));
        let n = 0;
        while (mots.length > 1 && mots.every((m) => m[n] && m[n].toLowerCase() === mots[0][n].toLowerCase())) n++;
        return (n ? mots[0].slice(0, n).join(' ').replace(/[\s:,;–—-]+$/, '') : '') || (liste[0] ? titreDe(liste[0]) : '');
    }

    /**
     * La fenêtre d'une saga : son nom, ses séries dans l'ordre, et de quoi en ajouter.
     * @param {{ favs: any[], nom?: string, depart?: string[], surChangement?: () => void }} o
     */
    async function ouvrir(o) {
        await MH.charger('assets/js/glisser-rangees.js');
        const { favs } = o, existante = o.nom || '';
        let choix = existante ? series(favs, existante) : (o.depart || []).map((id) => favs.find((f) => String(f.mangaId) === String(id))).filter(Boolean);
        const { boite: form, fermer } = MH.fenetre(MH.html`<form class="mh-modal saga-modal" role="dialog" aria-modal="true" aria-labelledby="sagaTitre">
            <div class="mh-modal-title" id="sagaTitre">${existante ? 'Modifier la saga' : 'Créer une saga'}</div>
            <label class="list-modal-label" for="sagaNom">Nom</label>
            <input type="text" id="sagaNom" class="list-modal-input" maxlength="160" required list="sagaNoms" autocomplete="off" value="${existante || nomPropose(choix)}">
            <datalist id="sagaNoms">${noms(favs).filter((n) => n !== existante).map((n) => MH.html`<option value="${n}"></option>`)}</datalist>
            <div class="list-modal-label" id="sagaOrdre">Ordre de lecture</div>
            <div class="saga-series" role="group" aria-labelledby="sagaOrdre"></div>
            <label class="list-modal-label" for="sagaCherche">Ajouter une série de ta bibliothèque</label>
            <input type="search" id="sagaCherche" class="list-modal-input" placeholder="Titre de la série" autocomplete="off">
            <div class="saga-trouvees"></div>
            <div class="mh-modal-actions">
                ${existante ? MH.html`<button type="button" class="mh-modal-btn ghost" data-defaire>Défaire la saga</button>` : ''}
                <button type="button" class="mh-modal-btn ghost" data-annuler>Annuler</button>
                <button type="submit" class="mh-modal-btn primary">Enregistrer</button></div></form>`, { fermerSurFond: false });
        const q = (s) => /** @type {HTMLElement} */ (form.querySelector(s));
        const zone = q('.saga-series'), trouvees = q('.saga-trouvees'), cherche = /** @type {HTMLInputElement} */ (q('#sagaCherche')), nom = /** @type {HTMLInputElement} */ (q('#sagaNom'));
        const ok = /** @type {HTMLButtonElement} */ (q('[type=submit]'));

        function peindre(foyer) {
            ok.disabled = !choix.length;
            zone.innerHTML = choix.length ? MH.html`<ol class="df-rangees">${choix.map((f, i) => MH.html`<li class="df-rangee" data-id="${f.mangaId}">
                <button type="button" class="df-poignee" aria-label="${`Déplacer ${titreDe(f)}`}" aria-describedby="sagaAide">${MH.brut(MH.glisserRangees.POIGNEE)}</button>
                <span class="saga-rang">${i + 1}</span>
                <img class="df-couv" src="${MH.brut(couvDe(f))}" alt="" data-repli="${MH.placeholderCover(f.mangaId)}">
                <div class="df-texte"><span class="df-titre">${titreDe(f)}</span><span class="df-etat">${STATUTS[f.status] || 'Pas commencé'}${f.saga && f.saga !== existante ? ` · quitte « ${f.saga} »` : ''}</span></div>
                <button type="button" class="df-plus" data-oter aria-label="${`Retirer ${titreDe(f)} de la saga`}">${MH.brut(MH.icon('corbeille', 17))}</button>
            </li>`)}</ol><span id="sagaAide" hidden>Flèche haut ou bas pour changer de place</span>`.toString()
                : MH.html`<p class="saga-vide">Aucune série pour l’instant. Cherches-en une ci-dessous.</p>`.toString();
            if (foyer) /** @type {HTMLElement} */ (zone.querySelector(`[data-id="${CSS.escape(foyer)}"] .df-poignee`))?.focus({ preventScroll: true });
        }
        function chercher() {
            const mot = cherche.value.trim().toLowerCase();
            const l = mot ? favs.filter((f) => !choix.includes(f) && titreDe(f).toLowerCase().includes(mot)).slice(0, 5) : [];
            trouvees.innerHTML = mot && !l.length ? MH.html`<p class="saga-vide">Aucune série de ta bibliothèque ne porte ce titre.</p>`.toString()
                : MH.html`${l.map((f) => MH.html`<button type="button" class="saga-trouvee" data-ajouter="${f.mangaId}"><img class="df-couv" src="${MH.brut(couvDe(f))}" alt="" data-repli="${MH.placeholderCover(f.mangaId)}"><span>${titreDe(f)}</span>${MH.brut(MH.icon('plus', 17))}</button>`)}`.toString();
        }
        MH.glisserRangees(zone, (id, rang) => {
            if (rang === null) return;
            const f = choix.find((x) => String(x.mangaId) === id);
            choix = choix.filter((x) => x !== f); choix.splice(rang, 0, f);
            peindre(id);
        });
        cherche.addEventListener('input', chercher);
        // Entrée dans la recherche ajoute la première trouvée, elle n'enregistre pas.
        cherche.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); /** @type {HTMLElement} */ (trouvees.querySelector('[data-ajouter]'))?.click(); } });
        form.addEventListener('click', async (e) => {
            const b = /** @type {HTMLElement} */ (e.target).closest('button');
            if (!b) return;
            if ('annuler' in b.dataset) fermer();
            if (b.dataset.ajouter) {
                choix.push(favs.find((f) => String(f.mangaId) === b.dataset.ajouter));
                if (!nom.value.trim()) nom.value = nomPropose(choix);
                cherche.value = ''; chercher(); peindre(); cherche.focus();
            }
            if ('oter' in b.dataset) { const id = /** @type {HTMLElement} */ (b.closest('.df-rangee')).dataset.id; choix = choix.filter((f) => String(f.mangaId) !== id); peindre(); }
            if ('defaire' in b.dataset) envoyer(existante, []);
        });
        async function envoyer(n, ids) {
            ok.disabled = true;
            try {
                await window.API.me.definirSaga(n, ids, existante !== n ? existante : '');
                for (const f of favs) if (f.saga && (f.saga === n || f.saga === existante)) { f.saga = null; f.sagaRang = null; }
                ids.forEach((id, i) => { const f = favs.find((x) => x.mangaId === id); f.saga = n; f.sagaRang = i + 1; });
                fermer();
                MH.toast(ids.length ? 'Saga enregistrée' : 'Saga défaite');
                o.surChangement?.();
            } catch (err) { ok.disabled = false; MH.toastErreur(err); }
        }
        form.addEventListener('submit', (e) => { e.preventDefault(); if (nom.value.trim() && choix.length) envoyer(nom.value.trim(), choix.map((f) => f.mangaId)); });
        peindre();
        (choix.length ? nom : cherche).focus();
    }

    /** Sur la fiche : les séries de la saga, celle-ci marquée, et la suivante nommée. */
    function monter(bloc, favs, id, surChangement) {
        const moi = favs.find((f) => String(f.mangaId) === String(id));
        bloc.hidden = !moi?.saga;
        if (bloc.hidden) { bloc.innerHTML = ''; return; }
        const l = series(favs, moi.saga), apres = suivante(favs, id);
        bloc.innerHTML = MH.html`<div class="chapters-block-header"><h2 class="chapters-block-title">${`Saga : ${moi.saga}`}</h2>
                <button type="button" class="section-link" data-saga>Modifier la saga</button></div>
            ${apres ? MH.html`<p class="saga-suite">Ensuite, lis <a href="${lien(apres)}">${titreDe(apres)}</a>.</p>` : ''}
            <ol class="saga-rail">${l.map((f, i) => MH.html`<li><a href="${lien(f)}" ${f === moi ? MH.brut('aria-current="page"') : ''}>
                <span class="saga-couv"><img src="${MH.brut(couvDe(f))}" alt="" loading="lazy" data-repli="${MH.placeholderCover(f.mangaId)}"></span>
                <span class="saga-nom"><b>${i + 1}</b> ${titreDe(f)}</span><span class="saga-etat">${STATUTS[f.status] || 'Pas commencé'}</span></a></li>`)}</ol>`.toString();
        bloc.querySelector('[data-saga]').addEventListener('click', () => ouvrir({ favs, nom: moi.saga, surChangement }));
        const ici = bloc.querySelector('[aria-current]'), rail = bloc.querySelector('.saga-rail');
        if (ici && rail) rail.scrollLeft = /** @type {HTMLElement} */ (ici.parentElement).offsetLeft - rail.clientWidth / 3;
    }

    MH.sagas = { series, noms, suivante, nomPropose, ouvrir, monter, titreDe, lien };
})();
