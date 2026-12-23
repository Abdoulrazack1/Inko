// collection-detail.js — une de ses listes de lecture (PAGE-07, refaite pour UXD-75)
(function () {
    'use strict';
    const listId = new URLSearchParams(location.search).get('id');
    const STATUTS = { reading: 'En cours', completed: 'Terminé', planned: 'À lire', paused: 'En pause', dropped: 'Abandonné' };
    let list = null;
    let favs = new Map();      // ce qu'on sait de chaque série dans sa bibliothèque
    let organise = false;      // on range et on retire, une rangée par série
    let tri = 'manuel';
    let lue = 0;               // quand on l'a chargée pour la dernière fois
    const q = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
    // SOC-05 : ce que ce compte peut faire ici. Sans rôle (hub plus ancien), la liste est à soi.
    const aMoi = () => !list.role || list.role === 'proprietaire';
    const ecrire = () => !list.smart && list.role !== 'lire';
    const aPlusieurs = () => !aMoi() || !!list.membres?.length;

    document.addEventListener('DOMContentLoaded', () => {
        MH.initPage('collections');
        const voulu = window.Storage?.getPref?.('listeTri');
        if (window.MHListe.TRIS[voulu]) tri = voulu;
        q('cdContent').addEventListener('click', clic);
        load();
        // À plusieurs, elle a pu changer pendant qu'on était ailleurs.
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible' && list && aPlusieurs() && !organise && Date.now() - lue > 15000) load();
        });
    });

    async function load() {
        await (API.ready || Promise.resolve());   // arrivée directe : la session s'ouvre à peine
        if (!API.isLoggedIn()) return renderGuard('Connecte-toi pour voir cette liste.');
        if (!listId)          return renderGuard('Liste introuvable.');
        let lists = [];
        connaitre(window.Storage?.getCachedLibrary?.()?.favs);
        try { lists = await API.me.lists(); }
        catch (e) {
            q('cdTete').innerHTML = '';
            MH.poserEtatErreur('cdContent', e, { niveau: 1, onRetry: () => load() });
            return;
        }
        list = lists.find(l => String(l.id) === String(listId));
        if (!list) return renderGuard('Liste introuvable ou supprimée.');
        lue = Date.now();
        titrer();
        render();
        // Où l'on en est dans chaque série : utile, jamais attendu.
        try { connaitre(await API.me.favorites()); if (!organise) render(); } catch (e) { /* la page se lit sans */ }
    }
    const connaitre = (l) => { if (Array.isArray(l)) favs = new Map(l.map((f) => [String(f.mangaId), f])); };
    const titrer = () => { document.title = `Inko — ${list.name}`; };

    // La page porte son titre même quand elle n'a rien à montrer.
    function renderGuard(msg) {
        q('cdTete').innerHTML = '';
        MH.poserEtatVide('cdContent', { signe: ['迷', 285], titre: msg, niveau: 1, actions: [{ libelle: 'Mes listes', href: 'collections.html' }] });
    }

    const statut = (m) => favs.get(String(m.id))?.status;
    /** Où l'on en est : « Terminé », « 12 à lire », « En pause ». Rien si la série n'est pas suivie. */
    function etat(m) {
        const f = favs.get(String(m.id));
        if (!f) return '';
        if (f.status !== 'completed' && f.unreadCount > 0) return `${f.unreadCount} à lire`;
        return STATUTS[f.status] || '';
    }
    /** Dans une liste à plusieurs, qui l'a ajoutée, quand ce n'est pas soi. */
    const par = (m) => (m.par && m.par !== API.user?.username ? `par ${m.par}` : '');
    const legende = (m) => { const l = [etat(m), par(m)].filter(Boolean); return l.length ? l.map((x, i) => MH.html`${i ? ' · ' : ''}<span>${x}</span>`) : ''; };

    // SOC-05 : avec qui on la remplit. Son auteur y touche pour inviter.
    function gens() {
        if (!aPlusieurs()) return '';
        const moi = API.user?.username;
        const noms = [...(aMoi() ? [] : [list.proprietaire?.nom]), ...(list.membres || []).map((m) => m.nom)].filter((n) => n && n !== moi);
        const dedans = MH.html`<span class="cd-inis" aria-hidden="true">${noms.slice(0, 4).map((n) => MH.html`<span class="cd-ini">${[...n][0].toUpperCase()}</span>`)}</span><span>${MH.enumerer(noms)}</span>`;
        return aMoi() ? MH.html`<button type="button" class="cd-gens" id="cdGens" aria-label="Invités : ${MH.enumerer(noms)}">${dedans}</button>` : MH.html`<p class="cd-gens">${dedans}</p>`;
    }
    async function inviter() {
        try { if (!window.MHListeMembres) await MH.charger('assets/js/liste-membres.js'); await window.MHListeMembres.ouvrir(list, render); } catch (e) { MH.toastErreur(e); }
    }
    async function quitter() {
        if (!await MH.confirm(`Tu ne verras plus « ${list.name} ». ${list.proprietaire?.nom || 'Son auteur'} pourra t’inviter à nouveau.`, { title: 'Quitter cette liste ?', okText: 'Quitter', danger: true })) return;
        try { await API.me.quitterListe(list.id); location.href = 'collections.html'; } catch (e) { MH.toastErreur(e); }
    }
    async function dupliquer() {
        try { const r = await API.me.copierListes([list.id], list.name); location.href = `collection-detail.html?id=${encodeURIComponent(r.id)}`; } catch (e) { MH.toastErreur(e); }
    }

    function render() { renderTete(); renderContent(); }

    function renderTete() {
        const items = list.items || [], finies = items.filter((m) => statut(m) === 'completed').length;
        // On reprend ce qui est commencé, sinon la première qui n'est pas finie.
        const suite = items.find((m) => statut(m) === 'reading') || items.find((m) => statut(m) !== 'completed') || items[0];
        const mot = !suite ? '' : statut(suite) === 'reading' ? 'Continuer' : statut(suite) === 'completed' ? 'Relire' : 'Commencer';
        const faits = [window.MHListe.compte(items.length), ...(finies ? [`${finies} terminée${finies > 1 ? 's' : ''}`] : []),
            ...(list.smart ? ['Intelligente'] : []), ...(aMoi() ? [list.isPublic ? 'Publique' : 'Privée'] : [`par ${list.proprietaire?.nom}`, ...(ecrire() ? [] : ['lecture seule'])]),
            ...(list.createdAt ? [`créée le ${MH.date(list.createdAt, 'longue')}`] : [])];
        // L'affiche ne se pose qu'une fois : la refaire à chaque réponse du hub
        // rejouerait l'éventail et ferait sauter la couleur.
        if (!q('cdTexte')) {
            q('cdTete').innerHTML = MH.html`<a class="cd-retour" href="collections.html">${MH.brut(MH.icon('chevron', 16))}Mes listes</a>
                <div class="affiche cd-affiche" id="cdAffiche"><div class="cd-texte" id="cdTexte"></div><div class="eventail" aria-hidden="true"></div></div>
                <div class="cd-barre" id="cdBarre"></div>`.toString();
        }
        MH.eventail(q('cdAffiche'), items, 1);
        q('cdTexte').innerHTML = MH.html`<h1 class="cd-title">${list.name}</h1>
            ${list.description ? MH.html`<p class="cd-desc">${list.description}</p>` : ''}
            <p class="cd-faits">${faits.map((f, i) => MH.html`${i ? ' · ' : ''}<span>${f}</span>`)}</p>
            ${gens()}
            ${finies ? MH.html`<div class="cd-avance" aria-hidden="true"><i style="--part:${Math.round((finies / items.length) * 100)}%"></i></div>` : ''}
            <div class="cd-actions">
                ${suite ? MH.html`<a class="btn btn-primary" id="cdLire" href="serie.html?id=${encodeURIComponent(suite.id)}&source=${encodeURIComponent(srcOf(suite))}" aria-label="${mot} : ${suite.title || suite.id}" title="${suite.title || suite.id}">${mot}</a>` : ''}
                ${!ecrire() ? '' : MH.html`<button type="button" class="btn ${items.length ? 'btn-ghost' : 'btn-primary'}" id="cdAjouter">Ajouter une série</button>`}
                <button type="button" class="df-plus" id="cdPlus" aria-haspopup="menu" aria-label="Actions sur la liste">${MH.brut(MH.icon('points', 20))}</button>
            </div>`.toString();
        // Sous l'affiche, ce qui agit sur la grille : l'ordre, et la ranger.
        q('cdBarre').hidden = items.length < 2 && !organise;
        q('cdBarre').innerHTML = organise ? MH.html`<p>Glisse une série, ou déplace-la avec les flèches.</p><button type="button" class="btn btn-secondary" id="cdFini">Terminé</button>`.toString() : MH.html`
            <select class="champ cd-tri" id="cdTri" aria-label="Trier la liste">${Object.entries(window.MHListe.TRIS).map(([v, l]) => MH.html`<option value="${v}"${v === tri ? MH.brut(' selected') : ''}>${l}</option>`)}</select>
            ${!ecrire() ? '' : MH.html`<button type="button" class="btn btn-ghost" id="cdOrganiser">Organiser</button>`}`.toString();
        q('cdFini')?.addEventListener('click', () => { organise = false; render(); q('cdOrganiser')?.focus(); });
        q('cdOrganiser')?.addEventListener('click', organiser);
        q('cdAjouter')?.addEventListener('click', ajouterSerie);
        q('cdPlus')?.addEventListener('click', menuDeLaListe);
        q('cdGens')?.addEventListener('click', inviter);
        q('cdTri')?.addEventListener('change', (e) => {
            tri = /** @type {HTMLSelectElement} */ (e.target).value;
            window.Storage?.setPref?.('listeTri', tri);
            renderContent();
        });
    }
    function srcOf(m) { return m.source || API.sources.current; }

    async function ouvrirMenu(btn, titre, entrees) {
        try { if (!MH.menuContexte) await MH.charger('assets/js/menu-contexte.js'); } catch (e) { MH.toastErreur(e); return; }
        const r = btn.getBoundingClientRect();
        MH.menuContexte({ x: r.right, y: r.bottom, declencheur: btn, titre, entrees });
    }
    function menuDeLaListe() {
        if (!aMoi()) return ouvrirMenu(q('cdPlus'), list.name, [
            { ico: 'copy', libelle: 'Copier dans mes listes', act: dupliquer },
            null,
            { ico: 'corbeille', libelle: 'Quitter la liste', danger: true, act: quitter },
        ]);
        ouvrirMenu(q('cdPlus'), list.name, [
            { ico: 'plus', libelle: 'Inviter quelqu’un', act: inviter },
            { ico: 'crayon', libelle: 'Modifier', act: () => window.MHListe.modifier(list, (x) => { Object.assign(list, x); titrer(); renderTete(); }) },
            ...(list.smart ? [{ ico: 'target', libelle: 'Régler les critères', act: () => { location.href = `collections.html?regler=${encodeURIComponent(list.id)}`; } }] : []),
            { ico: 'envoi', libelle: 'Partager', act: () => window.MHListe.partager(list, renderTete).catch(MH.toastErreur) },
            ...(list.isPublic ? [{ ico: 'lock', libelle: 'Rendre privée', act: rendrePrivee }] : []),
            null,
            { ico: 'corbeille', libelle: 'Supprimer la liste', danger: true, act: supprimer },
        ]);
    }
    async function rendrePrivee() {
        try { await API.me.updateList(list.id, { isPublic: false }); } catch (e) { MH.toastErreur(e); return; }
        list.isPublic = false;
        renderTete();
        MH.toast('Liste privée : son lien ne s’ouvre plus');
    }
    async function supprimer() {
        if (!await MH.confirm(`Supprimer la liste « ${list.name} » ?`, { danger: true, okText: 'Supprimer' })) return;
        try { await API.me.deleteList(list.id); MH.toast?.('Liste supprimée'); location.href = 'collections.html'; }
        catch (e) { MH.toastErreur(e); }
    }
    function ajouterSerie() {
        window.MHListe.ajouter(list, (it) => {
            if (aPlusieurs()) it.par = API.user?.username;
            list.items = [...(list.items || []).filter(x => String(x.id) !== String(it.id)), it];
            render();
        });
    }

    function renderContent() {
        const el = q('cdContent'), items = list.items || [];
        if (!items.length) {
            MH.poserEtatVide(el, { signe: ['束', 170], titre: 'Cette liste est vide',
                texte: !ecrire() ? (aMoi() ? 'Aucune série de ta bibliothèque ne suit ses critères pour l’instant.' : 'Rien pour l’instant.')
                    : 'Ajoute une série ici, ou depuis sa page.' });
            return;
        }
        if (organise) return renderRangees(el, items);
        // Glisser n'a de sens que dans l'ordre qu'on range soi-même.
        const glisse = tri === 'manuel' && ecrire() && items.length > 1;
        el.innerHTML = MH.html`<ul class="cd-series-grid">${window.MHListe.trier(items, tri).map((m) => window.MHListe.carte(m, { etat: legende(m), plus: ecrire(), glisse }))}</ul>`.toString();
        if (glisse) armerReordonnancement(el.querySelector('.cd-series-grid'));
    }

    // ── Organiser (UXD-75) ───────────────────────────────────
    // Glisser une couverture dans une grille ne se fait ni au doigt ni au
    // clavier : une rangée par série, avec sa poignée et sa corbeille.
    async function organiser() {
        try { await MH.charger('assets/js/glisser-rangees.js'); } catch (e) { MH.toastErreur(e); return; }
        const zone = q('cdContent');
        if (!zone.dataset.glisse) {
            zone.dataset.glisse = '1';
            MH.glisserRangees(zone, (id, rang) => { if (organise && rang !== null) deplacer(id, rang); });
        }
        organise = true;
        render();
        q('cdFini').focus();
    }
    function renderRangees(el, items) {
        const foyer = /** @type {HTMLElement} */ (document.activeElement)?.closest?.('#cdContent .df-rangee')?.getAttribute('data-id');
        el.innerHTML = MH.html`<div class="cd-ordre"><span id="cdAide" hidden>Flèche haut ou bas pour changer de place</span>
            <ol class="df-rangees">${items.map((m, i) => MH.html`<li class="df-rangee" data-id="${m.id}">
                <button type="button" class="df-poignee" aria-label="Déplacer « ${m.title || m.id} »" aria-describedby="cdAide">${MH.brut(MH.glisserRangees.POIGNEE)}</button>
                <span class="cd-rang">${i + 1}</span>
                <img class="df-couv" src="${MH.brut(MH.cover(m.cover, MH.placeholderCover(m.id)))}" alt="" loading="lazy" data-repli="${MH.brut(MH.placeholderCover(m.id))}">
                <div class="df-texte"><span class="df-titre">${m.title || 'Sans titre'}</span>${legende(m) ? MH.html`<span class="df-etat">${legende(m)}</span>` : ''}</div>
                <button type="button" class="df-plus" data-remove="${m.id}" aria-label="Retirer « ${m.title || m.id} »">${MH.brut(MH.icon('corbeille', 17))}</button></li>`)}</ol></div>`.toString();
        if (foyer) /** @type {HTMLElement} */ (el.querySelector(`[data-id="${CSS.escape(foyer)}"] .df-poignee`))?.focus({ preventScroll: true });
    }
    async function deplacer(id, rang) {
        const m = list.items.find((x) => String(x.id) === String(id));
        const ordre = list.items.filter((x) => x !== m);
        ordre.splice(rang, 0, m);
        list.items = ordre;
        renderContent();
        await enregistrerOrdre();
    }
    async function enregistrerOrdre() {
        try { await API.me.reorderList(list.id, list.items.map((x) => x.id)); }
        catch (e) { MH.toastErreur(e, { quoi: 'Ordre non enregistré.' }); }
    }

    function clic(e) {
        const retirer = e.target.closest('[data-remove]');
        if (retirer) return removeItem(retirer.dataset.remove);
        const plus = e.target.closest('.cd-serie-card .df-plus');
        if (!plus) return;
        const id = plus.closest('[data-id]').dataset.id, m = list.items.find((x) => String(x.id) === id);
        ouvrirMenu(plus, m.title || id, [
            ...(tri === 'manuel' && list.items[0] !== m ? [{ ico: 'upload', libelle: 'Mettre en premier', act: () => deplacer(id, 0) }] : []),
            ...(list.items.length > 1 ? [{ ico: 'layers', libelle: 'Organiser la liste', act: organiser }] : []),
            null,
            { ico: 'corbeille', libelle: 'Retirer de la liste', danger: true, act: () => removeItem(id) },
        ]);
    }

    // ── Réordonnancement à la souris (audit AMEL-37) ─────────
    // `list_items.position` servait DÉJÀ au tri (ORDER BY position, added_at)
    // mais aucune route ne l'écrivait : l'ordre affiché était celui de l'ajout.
    function armerReordonnancement(grille) {
        let source = null;
        const sansRepere = () => grille.querySelectorAll('.cd-drop-before').forEach(x => x.classList.remove('cd-drop-before'));

        grille.addEventListener('dragstart', (e) => {
            source = e.target.closest('.cd-serie-card');
            if (!source) return;
            source.classList.add('cd-dragging');
            e.dataTransfer.effectAllowed = 'move';
            // Firefox n'amorce pas le glissement sans données attachées.
            try { e.dataTransfer.setData('text/plain', source.dataset.id); } catch (err) { /* noop */ }
        });
        grille.addEventListener('dragend', () => { source?.classList.remove('cd-dragging'); sansRepere(); source = null; });
        grille.addEventListener('dragover', (e) => {
            if (!source) return;
            e.preventDefault();                       // sans ça, le dépôt est refusé
            const cible = e.target.closest('.cd-serie-card');
            sansRepere();
            if (cible && cible !== source) cible.classList.add('cd-drop-before');
        });
        grille.addEventListener('drop', (e) => {
            if (!source) return;
            e.preventDefault();
            const cible = e.target.closest('.cd-serie-card');
            sansRepere();
            if (!cible || cible === source) return;
            grille.insertBefore(source, cible);
            // L'ordre local est réaligné AVANT l'appel : un rendu ultérieur
            // repartirait sinon de l'ancien tableau.
            list.items = [...grille.querySelectorAll('.cd-serie-card')].map(c => list.items.find(it => String(it.id) === c.dataset.id)).filter(Boolean);
            enregistrerOrdre();
        });
    }

    // Retirer une œuvre est le geste le plus facile à faire par erreur.
    // « Annuler » la remet À SA PLACE, pas à la fin : `addToList` ajoute en
    // queue ; sans le `reorderList` qui suit, l'annulation laisserait une trace.
    async function removeItem(mangaId) {
        const items = list.items || [];
        const i = items.findIndex(it => String(it.id) === String(mangaId));
        const retiree = i >= 0 ? items[i] : null;
        const ordreAvant = items.map(it => String(it.id));
        try {
            await API.me.removeFromList(list.id, mangaId);
            list.items = items.filter(it => String(it.id) !== String(mangaId));
            if (!list.items.length) organise = false;
            render();
            // La corbeille qu'on vient d'utiliser n'est plus là : la suivante prend le focus.
            const suivantes = q('cdContent').querySelectorAll('.df-rangee .df-plus');
            /** @type {HTMLElement} */ (suivantes[Math.min(i, suivantes.length - 1)])?.focus({ preventScroll: true });
        } catch (e) { MH.toastErreur(e); return; }

        if (!retiree) { MH.toast?.('Retiré de la liste'); return; }
        MH.annuler(`« ${retiree.title || mangaId} » retiré de la liste.`, {
            surAnnulation: async () => {
                await API.me.addToList(list.id, mangaId, {
                    source: retiree.source, title: retiree.title, cover: retiree.cover,
                });
                list.items = [...(list.items || [])];
                list.items.splice(i, 0, retiree);
                // L'ordre d'avant, tel quel : il contient déjà l'œuvre au bon rang.
                try { await API.me.reorderList(list.id, ordreAvant); }
                catch (e) { MH.err?.('collection-detail.js', e); }
                render();
                MH.toast?.('Remis dans la liste');
            },
        });
    }
})();
