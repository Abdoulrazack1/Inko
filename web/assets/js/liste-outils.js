// liste-outils.js — compléter et ranger une liste sans la quitter (PAGE-07),
// la partager, et la carte d'une série : la même sur sa liste et sur celle
// qu'on partage (UXD-75).
(function () {
    'use strict';
    const MH = window.MH;
    const plier = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const TRIS = { manuel: 'Mon ordre', titre: 'Titre A–Z', recent: 'Ajout récent' };

    /** Une copie : « Mon ordre » reste celui de la liste. */
    function trier(items, mode) {
        const l = [...items];
        if (mode === 'titre') l.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), undefined, { numeric: true, sensitivity: 'base' }));
        if (mode === 'recent') l.sort((a, b) => new Date(b.addedAt || 0) - new Date(a.addedAt || 0));
        return l;
    }

    function ajouter(liste, surAjout) {
        const corps = document.createElement('div');
        corps.innerHTML = MH.html`<input type="search" class="lo-champ" id="loChamp" placeholder="Titre d’une série…" aria-label="Chercher une série à ajouter" autocomplete="off">
            <p class="lo-etat" id="loEtat" role="status">Ta bibliothèque d’abord, puis tes sources.</p><ul class="lo-liste" id="loListe"></ul>`;
        const champ = corps.querySelector('#loChamp'), etat = corps.querySelector('#loEtat'), ul = corps.querySelector('#loListe');
        const dedans = new Set((liste.items || []).map((i) => `${i.source || ''}|${i.id}`));
        let trouves = [], tour = 0, minuteur;
        const cle = (m) => `${m.source || ''}|${m.id}`;

        function peindre() {
            ul.innerHTML = MH.html`${trouves.map((m, i) => MH.html`<li><img src="${MH.brut(MH.cover(m.cover, MH.placeholderCover(m.id)))}" data-repli="${MH.brut(MH.placeholderCover(m.id))}" alt="" loading="lazy">
                <span class="lo-titre">${m.title}<small>${m.ou}</small></span>
                ${dedans.has(cle(m)) ? MH.html`<span class="lo-deja">Dans la liste</span>` : MH.html`<button type="button" class="btn btn-secondary btn-sm" data-i="${i}" aria-label="Ajouter : ${m.title}">Ajouter</button>`}</li>`)}`;
        }
        const verser = (l) => {
            const vus = new Set(trouves.map(cle));
            trouves.push(...l.filter((m) => m.id && m.title && !vus.has(cle(m))));
            // Repeindre sous le doigt ou sous le focus ferait manquer le bouton.
            const i = ul.contains(document.activeElement) ? document.activeElement.dataset.i : null;
            peindre();
            if (i != null) ul.querySelector(`[data-i="${i}"]`)?.focus();
        };
        async function chercher() {
            const q = champ.value.trim(), mon = ++tour;
            trouves = [];
            const favs = window.Storage?.getCachedLibrary?.()?.favs || [];
            const mots = plier(q).split(/\s+/).filter(Boolean);
            verser(favs.filter((f) => mots.every((t) => plier(f.title).includes(t))).slice(0, 8)
                .map((f) => ({ id: f.mangaId, source: f.source, title: f.title, cover: f.cover, ou: 'Dans ta bibliothèque' })));
            if (q.length < 2) { etat.textContent = 'Ta bibliothèque d’abord, puis tes sources.'; return; }
            etat.textContent = 'Recherche sur tes sources…';
            let sources = [], muettes = 0;
            try { sources = (await window.API.sources.list()).filter((s) => (!MH.isSourceEnabled || MH.isSourceEnabled(s.id)) && (s.capabilities || []).includes('search')); }
            catch (e) { if (mon === tour) etat.textContent = 'Sources injoignables : seule ta bibliothèque est cherchée.'; return; }
            await Promise.all(sources.map(async (s) => {
                try {
                    const r = await window.API.mangas.searchFor(s.id, { q, limit: 6 });
                    if (mon === tour) verser((r.results || []).slice(0, 6).map((m) => ({ id: m.id, source: s.id, title: m.title, cover: m.coverThumb || m.cover, ou: s.name || s.id })));
                } catch (e) { muettes++; }
            }));
            if (mon !== tour) return;
            etat.textContent = (trouves.length ? `${trouves.length} résultat(s)` : 'Aucun résultat')
                + (muettes ? ` · ${muettes} source(s) sans réponse` : '');
        }
        champ.addEventListener('input', () => { clearTimeout(minuteur); tour++; minuteur = setTimeout(chercher, 300); });
        ul.addEventListener('click', async (e) => {
            const b = e.target.closest('button[data-i]');
            if (!b) return;
            const m = trouves[b.dataset.i];
            b.disabled = true;
            try { await window.API.me.addToList(liste.id, m.id, { source: m.source, title: m.title, cover: m.cover }); }
            catch (err) { b.disabled = false; MH.toastErreur(err); return; }
            dedans.add(cle(m));
            surAjout({ id: m.id, source: m.source, title: m.title, cover: m.cover, addedAt: new Date().toISOString() });
            peindre();
            champ.focus();
            MH.announce?.(`${m.title} ajouté`);
        });
        MH.feuille({ titre: 'Ajouter à la liste', hauteur: 'edition', contenu: corps, actions: [{ libelle: 'Terminé', principal: true, onClick: (f) => f.fermer() }], onFermeture: () => { tour++; } });
        chercher();
        setTimeout(() => champ.focus(), 200);
    }

    function modifier(liste, surFait) {
        const corps = document.createElement('div');
        corps.innerHTML = MH.html`<label class="lo-bloc"><span>Nom</span><input type="text" class="lo-champ" id="loNom" maxlength="100" value="${liste.name}"></label>
            <label class="lo-bloc"><span>Description</span><textarea class="lo-champ" id="loDesc" rows="5" maxlength="1000">${liste.description || ''}</textarea></label>`;
        MH.feuille({ titre: 'Modifier la liste', hauteur: 'filtres', contenu: corps, actions: [{ libelle: 'Enregistrer', principal: true, onClick: async (f) => {
            const name = corps.querySelector('#loNom').value.trim(), description = corps.querySelector('#loDesc').value.trim();
            if (!name) { MH.toast('Donne un nom à la liste'); corps.querySelector('#loNom').focus(); return; }
            try { await window.API.me.updateList(liste.id, { name, description }); } catch (e) { MH.toastErreur(e); return; }
            f.fermer();
            surFait({ name, description });
            MH.toast('Liste modifiée');
        } }] });
    }
    /** « 9 séries », « 1 série », « Vide ». */
    const compte = (n) => (n > 1 ? `${n} séries` : n ? '1 série' : 'Vide');

    /**
     * La carte d'une série dans une liste.
     * @param {any} m  @param {{ etat?: any, plus?: boolean, glisse?: boolean }} [o]
     */
    function carte(m, o = {}) {
        const href = `serie.html?id=${encodeURIComponent(m.id)}&source=${encodeURIComponent(m.source || window.API.sources?.current || '')}`;
        const titre = m.title || 'Sans titre', repli = MH.placeholderCover(m.id);
        return MH.html`<li class="cd-serie-card" data-id="${m.id}"${o.glisse ? MH.brut(' draggable="true"') : ''}>
            <a class="cd-serie-card-cover" href="${href}" tabindex="-1" aria-hidden="true" draggable="false"><img src="${MH.brut(MH.cover(m.cover, repli))}" alt="" loading="lazy" draggable="false" data-repli="${MH.brut(repli)}"></a>
            <div class="cd-serie-card-pied"><a class="cd-serie-card-texte" href="${href}" draggable="false"><span class="cd-serie-card-title">${titre}</span>
                ${o.etat ? MH.html`<span class="cd-serie-card-etat">${o.etat}</span>` : ''}</a>
                ${o.plus ? MH.html`<button type="button" class="df-plus" aria-haspopup="menu" aria-label="Actions sur « ${titre} »">${MH.brut(MH.icon('points', 18))}</button>` : ''}</div></li>`;
    }

    /** Le lien public d'une liste, en QR et en clair (SOC-03). */
    async function partager(liste, surPublique) {
        const url = window.API.lien(`liste.html?id=${encodeURIComponent(liste.id)}`);
        if (!url) { MH.toast('Connecte un PC pour partager une liste'); return; }
        // Une liste privée n'a pas d'adresse que les autres puissent ouvrir :
        // on le propose ici, au lieu d'envoyer chercher le réglage ailleurs.
        if (!liste.isPublic) {
            if (!await MH.confirm('Elle est privée. Une fois publique, toute personne qui a le lien peut la lire.', { title: `Partager « ${liste.name} »`, okText: 'Rendre publique' })) return;
            await window.API.me.updateList(liste.id, { isPublic: true });
            liste.isPublic = true;
            surPublique?.();
        }
        // Le serveur refuse aussi une liste publique quand le PROFIL est privé —
        // c'est voulu. Sans cet avertissement, on enverrait un lien qui affiche
        // « cette liste n'existe pas » à tout le monde, sans savoir pourquoi.
        try {
            const st = await window.API.me.settings();
            if (st?.privacy?.privateProfile) {
                const ok = await MH.confirm(
                    'Ton profil est réglé sur « privé » : le lien affichera « liste introuvable » '
                    + 'pour les autres, même si la liste est publique.\n\n'
                    + 'Copier le lien quand même ?',
                    { okText: 'Copier quand même', cancelText: 'Annuler' });
                if (!ok) return;
            }
        } catch (e) { /* réglages indisponibles : on n'empêche pas le partage */ }
        if (!MH.partagerLien) await MH.charger('assets/js/partage-qr.js');
        await MH.partagerLien({ titre: 'Partager la liste', url, texte: liste.name });
    }

    window.MHListe = { TRIS, trier, ajouter, modifier, compte, carte, partager };
})();
