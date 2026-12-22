// ajout-liste.js — « Ajouter à une liste », d'une carte, d'une fiche ou d'une
// sélection (AMEL-39, refait pour UXD-76)
//
// Une seule feuille pour tout Inko : depuis une carte, il fallait taper le
// NUMÉRO d'une liste ; la fiche en avait une autre. Toucher une liste y range
// la série tout de suite, la retoucher l'en retire.
//
// Sorti de global.js (ARC-01) : chargé par `MH.charger` au premier clic.
(function () {
    'use strict';
    const MH = window.MH;
    // En dessous, tout tient sous le pouce : chercher prendrait plus de temps.
    const ASSEZ = 8;
    const plier = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

    const CSS = `
    .al-quoi{display:flex;align-items:center;gap:var(--sp-3);margin:0 0 var(--sp-3);color:var(--text2);font-size:var(--t-s)}
    .al-quoi b{color:var(--text);overflow-wrap:anywhere}
    .al-champ{--champ-rembourrage:0 var(--sp-4);width:100%;height:44px;margin-bottom:var(--sp-3)}
    .al-listes{margin:0;padding:0;list-style:none}
    .al-rangee{display:flex;align-items:center;gap:var(--sp-3);width:100%;min-height:72px;padding:var(--sp-2) 0;border:0;border-top:1px solid var(--border);background:none;color:var(--text);font:inherit;text-align:left;cursor:pointer}
    .al-rangee[disabled]{cursor:progress}
    .al-couv{flex:none;width:38px;overflow:hidden;background:var(--bg4)}
    .al-couv::before{content:'';display:block;padding-top:150%}
    .al-couv{position:relative}
    .al-couv img{position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover}
    .al-couv svg{position:absolute;top:50%;left:50%;margin:-9px 0 0 -9px;color:var(--text2)}
    .al-couv--neuve{border:1px dashed var(--border2);background:none}
    .al-texte{flex:1;min-width:0}
    .al-nom{display:block;font-weight:600;overflow-wrap:anywhere}
    .al-faits{display:block;margin-top:var(--sp-0);color:var(--text2);font-size:var(--t-s)}
    .al-coche{display:flex;flex:none;align-items:center;justify-content:center;width:26px;height:26px;border:1.5px solid var(--border2);border-radius:50%;color:transparent}
    .al-rangee:hover .al-coche{border-color:var(--text2)}
    [aria-pressed="true"] .al-coche{border-color:var(--puce-on-fond);background:var(--puce-on-fond);color:var(--puce-on-encre)}
    [aria-pressed="mixed"] .al-coche{border-color:var(--text2);color:var(--text2)}
    .al-creer{display:flex;gap:var(--sp-2);padding:var(--sp-3) 0;border-top:1px solid var(--border)}
    .al-creer input{--champ-rembourrage:0 var(--sp-3);flex:1;min-width:0;height:44px}
    .al-creer .btn{min-height:44px}`;

    const compte = (n) => (n ? `${n} série${n > 1 ? 's' : ''}` : 'Vide');

    /**
     * Range une ou plusieurs séries.
     * @param {{ id: string, source?: string, title?: string, cover?: string }[]} series
     */
    async function ouvrir(series) {
        if (!series.length) return;
        let listes;
        try {
            [listes] = await Promise.all([window.API.me.listesARemplir(), MH.feuille ? null : MH.charger('assets/js/feuille.js')]);
        } catch (e) { MH.toastErreur(e); return; }
        MH.poserStyle('mh-ajout-liste-css', CSS);

        const corps = document.createElement('div');
        const ids = series.map((s) => String(s.id));
        corps.innerHTML = MH.html`<p class="al-quoi">${series.length > 1 ? MH.html`<b>${series.length} séries choisies</b>` : MH.html`<b>${series[0].title || 'Cette série'}</b>`}</p>
            ${listes.length >= ASSEZ ? MH.html`<input type="search" class="champ al-champ" placeholder="Chercher une liste…" aria-label="Chercher une liste" autocomplete="off">` : ''}
            <ul class="al-listes"></ul><div class="al-neuve"></div>`.toString();
        const ul = corps.querySelector('.al-listes'), neuve = corps.querySelector('.al-neuve'), champ = /** @type {HTMLInputElement|null} */ (corps.querySelector('.al-champ'));

        const dedans = (l) => ids.filter((id) => (l.mangaIds || []).map(String).includes(id));
        const etat = (l) => { const n = dedans(l).length; return n === ids.length ? 'true' : n ? 'mixed' : 'false'; };
        function rangee(l) {
            const e = etat(l), une = (l.items || []).find((i) => i.cover) || (l.items || [])[0], n = (l.mangaIds || []).length;
            const repli = MH.placeholderCover(une ? une.id : `liste-${l.id}`);
            const faits = [compte(n), ...(l.role === 'ecrire' ? [`par ${l.proprietaire?.nom}`] : []), ...(e === 'mixed' ? [`${dedans(l).length} sur ${ids.length} déjà dedans`] : [])];
            return MH.html`<li><button type="button" class="al-rangee" data-liste="${l.id}" aria-pressed="${e}">
                <span class="al-couv" aria-hidden="true">${une ? MH.html`<img src="${MH.brut(MH.cover(une.cover, repli))}" alt="" data-repli="${MH.brut(repli)}">` : MH.brut(MH.icon('folder', 18))}</span>
                <span class="al-texte"><span class="al-nom">${l.name}</span><span class="al-faits">${faits.map((f, i) => MH.html`${i ? ' · ' : ''}<span>${f}</span>`)}</span></span>
                <span class="al-coche" aria-hidden="true">${MH.brut(MH.icon('check', 16))}</span></button></li>`;
        }
        function peindre() {
            const q = plier(champ?.value.trim());
            const vues = listes.filter((l) => !q || plier(l.name).includes(q));
            ul.innerHTML = vues.length ? vues.map((l) => rangee(l).toString()).join('')
                : q ? MH.html`<li class="al-quoi">Aucune liste ne porte ce nom.</li>`.toString() : '';
        }
        // Sans aucune liste, on est déjà en train d'en créer une.
        function peindreNeuve(ouverte) {
            neuve.innerHTML = (ouverte ? MH.html`<form class="al-creer"><input type="text" class="champ" maxlength="100" placeholder="${listes.length ? 'Nom de la nouvelle liste' : 'Nom de ta première liste'}" aria-label="Nom de la nouvelle liste" autocomplete="off">
                    <button type="submit" class="btn btn-primary">Créer</button></form>`
                : MH.html`<button type="button" class="al-rangee"><span class="al-couv al-couv--neuve" aria-hidden="true">${MH.brut(MH.icon('plus', 18))}</span><span class="al-texte al-nom">Nouvelle liste</span></button>`).toString();
            if (ouverte) neuve.querySelector('input').focus({ preventScroll: true });
        }

        const ajouter = (l, s) => window.API.me.addToList(l.id, s.id, { source: s.source, title: s.title, cover: s.cover });
        // La coche change tout de suite ; un refus du serveur la remet.
        async function basculer(l) {
            const avant = [...(l.mangaIds || [])], retire = etat(l) === 'true';
            const touchees = retire ? series : series.filter((s) => !avant.map(String).includes(String(s.id)));
            const n = touchees.length;
            const items = l.items || [];
            l.mangaIds = retire ? avant.filter((id) => !ids.includes(String(id))) : [...avant, ...touchees.map((s) => s.id)];
            l.items = retire ? items.filter((i) => !ids.includes(String(i.id))) : [...items, ...touchees];
            rafraichir(l);
            try {
                for (const s of touchees) await (retire ? window.API.me.removeFromList(l.id, s.id) : ajouter(l, s));
                dire(retire ? `Retiré de « ${l.name} »` : n > 1 ? `${n} séries ajoutées à « ${l.name} »` : `Ajouté à « ${l.name} »`);
            } catch (e) { l.mangaIds = avant; l.items = items; rafraichir(l); MH.toastErreur(e); }
        }
        function rafraichir(l) {
            const b = ul.querySelector(`[data-liste="${l.id}"]`);
            if (!b) return;
            const avaitFocus = b === document.activeElement;
            b.closest('li').outerHTML = rangee(l).toString();
            if (avaitFocus) /** @type {HTMLElement} */ (ul.querySelector(`[data-liste="${l.id}"]`)).focus({ preventScroll: true });
        }
        const dire = (t) => MH.announce(t);

        let file = Promise.resolve();   // deux touches rapides partent dans l'ordre
        ul.addEventListener('click', (e) => {
            const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-liste]'));
            const l = b && listes.find((x) => String(x.id) === b.dataset.liste);
            if (l) file = file.then(() => basculer(l));
        });
        champ?.addEventListener('input', peindre);
        neuve.addEventListener('click', (e) => { if (/** @type {HTMLElement} */ (e.target).closest('.al-rangee')) peindreNeuve(true); });
        neuve.addEventListener('submit', async (e) => {
            e.preventDefault();
            const saisie = neuve.querySelector('input'), nom = saisie.value.trim();
            if (!nom) { saisie.focus(); return; }
            const bouton = neuve.querySelector('button');
            bouton.disabled = true;
            try {
                const l = { items: [], mangaIds: [], ...await window.API.me.createList({ name: nom }), name: nom };
                listes = [l, ...listes];
                if (champ) champ.value = '';
                peindre();
                peindreNeuve(false);
                await basculer(l);
            } catch (err) { bouton.disabled = false; MH.toastErreur(err); }
        });

        peindre();
        const f = MH.feuille({ titre: 'Ajouter à une liste', hauteur: 'filtres', contenu: corps, actions: [{ libelle: 'Fermer', onClick: (x) => x.fermer() }] });
        peindreNeuve(!listes.length);
        return f;
    }

    /** `d` : les données du bouton (data-addlist, data-src, data-title, data-cover). */
    window.MH.ajouterAListe = (d) => ouvrir([{ id: d.addlist, source: d.src || undefined, title: d.title || undefined, cover: d.cover || undefined }]);
    window.MH.ajouterSeriesAListe = ouvrir;
})();
