// collections.js — Gestionnaire de listes de lecture (réel, via API)
(function () {
    'use strict';

    let lists = [];
    let outils = null;   // recherche, tri, fusion (listes-outils.js)
    let editId = null;   // id de la liste en cours d'édition (null = création)

    document.addEventListener('DOMContentLoaded', () => {
        MH.initPage('collections');
        wireModal();
        outils = window.MHListes.brancher({ listes: () => lists, peindre: renderGrid, recharger: load });
        document.getElementById('btnNewList')?.addEventListener('click', () => openModal());
        // MOB-33 : sans PC, les listes des autres s'ouvrent par leur lien.
        if (seul()) {
            document.getElementById('btnListeLien').hidden = false;
            document.getElementById('btnListeLien').addEventListener('click', ouvrirLien);
        }
        document.getElementById('listsGrid')?.addEventListener('click', (e) => { const b = e.target.closest('.df-plus'); if (b) menuListe(b); });
        document.getElementById('listesIdeesRang')?.addEventListener('click', (e) => {
            const b = e.target.closest('.ls-idee');
            // Le nom tel qu'il se lit sur la carte, donc dans la langue choisie.
            if (b) openModal({ name: b.querySelector('b').textContent, rules: IDEES[b.dataset.idee].rules });
        });
        load();
        window.addEventListener('auth:change', load);
    });

    const seul = () => !!window.INKO_AUTONOME && !window.INKO_HUB;
    async function ouvrirLien() {
        try { await MH.charger('assets/js/listes-seul.js'); await window.InkoListesSeul.ouvrir(); } catch (e) { MH.toastErreur(e); }
    }

    // Ce qu'une liste intelligente sait faire ne se devine pas derrière une
    // case à cocher : quatre réglages courants, prêts à valider.
    const IDEES = [
        { signe: '走', nom: 'À rattraper', texte: 'En cours, avec au moins 10 chapitres non lus.', rules: { status: ['reading'], nonLusMin: 10 } },
        { signe: '茶', nom: 'Laissées de côté', texte: 'En cours, mais pas ouvertes depuis un mois.', rules: { status: ['reading'], inactifJours: 30 } },
        { signe: '恋', nom: 'Coups de cœur', texte: 'Celles que tu as notées 5 étoiles.', rules: { minRating: 5 } },
        { signe: '旅', nom: 'À commencer', texte: 'Tout ce que tu as mis de côté pour plus tard.', rules: { status: ['planned'] } },
    ];
    /** Une idée déjà prise ne se repropose pas, même rebaptisée. */
    const memesRegles = (a, b) => !!a && Object.keys(a).length === Object.keys(b).length
        && Object.keys(b).every((c) => String(a[c]) === String(b[c]));
    function poserIdees() {
        const zone = document.getElementById('listesIdees'), rang = document.getElementById('listesIdeesRang');
        const reste = IDEES.filter((i) => !lists.some((l) => memesRegles(l.rules, i.rules)));
        zone.hidden = !reste.length || lists.length > 6;
        rang.innerHTML = MH.html`${reste.map((i) => MH.html`<button type="button" class="ls-idee signe-genre" data-signe="${i.signe}" data-idee="${IDEES.indexOf(i)}"><b>${i.nom}</b><span>${i.texte}</span></button>`)}`.toString();
    }

    async function load() {
        const state = document.getElementById('listsState');
        const grid = document.getElementById('listsGrid');
        if (!grid || !state) return;
        await (window.API?.ready || Promise.resolve());   // sinon « Connecte-toi » passait un instant

        if (!API.isLoggedIn()) {
            grid.innerHTML = '';
            document.getElementById('listesIdees').hidden = true;
            MH.poserEtatVide(state, {
                signe: ['束', 170], titre: 'Connecte-toi pour créer tes listes',
                texte: 'Range tes séries comme tu veux, et retrouve-les sur tous tes appareils.',
                actions: [{ libelle: 'Se connecter', href: 'connexion.html' }],
            });
            return;
        }

        afficherSuivies();   // PAGE-18 : sans attendre, et même sans liste à soi
        document.getElementById('listsOutils').hidden = true;
        if (!state.querySelector('.mh-sq')) MH.squelette(state, { n: 2, type: 'bloc' });
        grid.innerHTML = '';
        try {
            lists = await API.me.lists();
        } catch (e) {
            MH.poserEtatErreur(state, e, { onRetry: () => load() });
            return;
        }

        poserIdees();
        // Une seule invitation à créer quand il n'y a rien : celle du milieu.
        document.querySelector('.lists-head')?.classList.toggle('sans-liste', !lists.length);
        if (!lists.length) {
            MH.poserEtatVide(state, {
                signe: ['束', 170], titre: "Aucune liste pour l'instant",
                texte: 'Une liste réunit les séries que tu veux : à lire cet été, à prêter, à relire.',
                actions: [{ libelle: 'Créer une liste', onClick: () => openModal() }, ...(seul() ? [{ libelle: 'Ouvrir un lien', onClick: ouvrirLien }] : [])],
            });
            return;
        }

        state.innerHTML = '';
        renderGrid();
        // Depuis la page d'une liste intelligente : ses critères se règlent ici.
        const voulue = new URLSearchParams(location.search).get('regler');
        const aRegler = voulue && lists.find((l) => String(l.id) === voulue);
        if (aRegler) { history.replaceState(history.state, '', 'collections.html'); openModal(aRegler); }
    }

    // ── Listes suivies (PAGE-18) ─────────────────────────────
    async function afficherSuivies() {
        const zone = document.getElementById('listesSuivies'), ul = document.getElementById('listesSuiviesListe');
        if (!zone || !ul || !API.listes?.suivies) return;
        let suivies;
        try { suivies = await API.listes.suivies(); } catch (e) { zone.hidden = true; return; }
        zone.hidden = !suivies.length;
        const { carte, compte, teinter } = window.MHListes;
        ul.innerHTML = MH.html`${suivies.map((l) => carte({
            id: l.id, href: `liste.html?id=${encodeURIComponent(l.id)}`, nom: l.name, texte: l.description,
            faits: [compte(l.items), `par ${l.owner}`], oeuvres: l.couvertures || [],
        }))}`.toString();
        teinter(ul);
        ul.onclick = (e) => {
            const b = e.target.closest('.df-plus'), li = b?.closest('[data-list-id]');
            const l = li && suivies.find((x) => String(x.id) === li.dataset.listId);
            if (!l) return;
            ouvrirMenu(b, l.name, [{ ico: 'fermer', libelle: 'Ne plus suivre', act: async () => {
                try {
                    await API.listes.nePlusSuivre(l.id);
                    li.remove();
                    zone.hidden = !ul.children.length;
                    MH.toast?.('Tu ne suis plus cette liste');
                } catch (err) { MH.toastErreur(err); }
            } }]);
        };
    }

    // Une liste intelligente se dit : on n'y ajoute rien à la main, son contenu
    // change tout seul (AMEL-38).
    const aMoi = (l) => !l.role || l.role === 'proprietaire';
    const faits = (l) => [window.MHListes.compte((l.items || []).length),
        // SOC-05 : la liste d'un autre dit de qui elle vient ; la sienne, avec qui.
        ...(aMoi(l) ? [l.isPublic ? 'Publique' : 'Privée', ...(l.membres?.length ? [`avec ${MH.enumerer(l.membres.map((m) => m.nom))}`] : [])] : [`par ${l.proprietaire?.nom}`]),
        ...(l.smart ? ['Intelligente'] : [])];

    function renderGrid() {
        const grid = document.getElementById('listsGrid');
        if (!grid) return;
        const visibles = outils.visibles();
        if (!visibles.length) { MH.poserEtatVide(grid, { titre: 'Aucune liste ne correspond', densite: 'compact' }); return; }
        grid.innerHTML = MH.html`${visibles.map((l) => window.MHListes.carte({
            id: l.id, href: `collection-detail.html?id=${encodeURIComponent(l.id)}`, nom: l.name, texte: l.description,
            faits: faits(l), oeuvres: l.items || [],
        }))}`.toString();
        window.MHListes.teinter(grid);
    }

    // ── Les gestes rares, derrière « ⋯ » ─────────────────────
    async function ouvrirMenu(btn, titre, entrees) {
        try { if (!MH.menuContexte) await MH.charger('assets/js/menu-contexte.js'); } catch (e) { MH.toastErreur(e); return; }
        const r = btn.getBoundingClientRect();
        MH.menuContexte({ x: r.right, y: r.bottom, declencheur: btn, titre, entrees });
    }
    function menuListe(btn) {
        const l = lists.find((x) => String(x.id) === btn.closest('[data-list-id]')?.dataset.listId);
        if (!l) return;
        const dupliquer = { ico: 'copy', libelle: 'Dupliquer', act: async () => { try { await window.MHListes.dupliquer(l); load(); } catch (e) { MH.toastErreur(e); } } };
        if (!aMoi(l)) return ouvrirMenu(btn, l.name, [dupliquer, null, { ico: 'corbeille', libelle: 'Quitter la liste', danger: true, act: async () => {
            if (!await MH.confirm(`Tu ne verras plus « ${l.name} ». ${l.proprietaire?.nom || 'Son auteur'} pourra t’inviter à nouveau.`, { title: 'Quitter cette liste ?', okText: 'Quitter', danger: true })) return;
            try { await API.me.quitterListe(l.id); load(); } catch (e) { MH.toastErreur(e); }
        } }]);
        ouvrirMenu(btn, l.name, [
            { ico: 'crayon', libelle: 'Modifier', act: () => openModal(l) },
            dupliquer,
            { ico: 'plus', libelle: 'Inviter quelqu’un', act: async () => {
                try { if (!window.MHListeMembres) await MH.charger('assets/js/liste-membres.js'); await window.MHListeMembres.ouvrir(l, renderGrid); } catch (e) { MH.toastErreur(e); }
            } },
            { ico: 'envoi', libelle: 'Partager', act: async () => {
                try { if (!window.MHListe) await MH.charger('assets/js/liste-outils.js'); await window.MHListe.partager(l, renderGrid); } catch (e) { MH.toastErreur(e); }
            } },
            null,
            { ico: 'corbeille', libelle: 'Supprimer', danger: true, act: () => deleteList(l.id) },
        ]);
    }

    async function deleteList(id) {
        const l = lists.find(x => String(x.id) === String(id));
        if (!l) return;
        // UX-01 : la question « définitive ? » laisse place à « Annuler » :
        // la liste est recréée avec ses réglages et son contenu, dans l'ordre.
        // (Une liste intelligente n'a pas de contenu propre : ses règles suffisent.)
        try {
            await API.me.deleteList(id);
            load();
            if (!MH.annuler) { MH.toast?.('Liste supprimée'); return; }
            MH.annuler(`Liste « ${l.name} » supprimée`, {
                surAnnulation: async () => {
                    const r = await API.me.createList({ name: l.name, description: l.description || '', isPublic: !!l.isPublic, rules: l.rules || undefined });
                    if (!l.smart && r && r.id && Array.isArray(l.items)) {
                        for (const it of l.items) {
                            // (le serveur retire lui-même l'enveloppe du proxy d'images)
                            await API.me.addToList(r.id, it.id, { source: it.source, title: it.title, cover: it.cover });
                        }
                        if (l.items.length > 1) await API.me.reorderList(r.id, l.items.map(it => it.id));
                    }
                    load();
                },
            });
        } catch (e) { MH.toastErreur(e, { quoi: 'Suppression impossible.' }); }
    }

    // ── Modale ──
    function openModal(list) {
        if (!modale) return;
        if (!fenetreListe) {
            fenetreListe = MH.fenetre(modale, {
                voile: 'list-modal-backdrop',
                surFermeture: () => { fenetreListe = null; editId = null; },
            });
            fenetreListe.veil.hidden = false;
        }
        editId = list?.id || null;   // une idée remplit la fenêtre sans être encore une liste
        document.getElementById('listModalTitle').textContent = editId ? 'Modifier la liste' : 'Nouvelle liste';
        document.getElementById('listName').value = list ? (list.name || '') : '';
        document.getElementById('listDesc').value = list ? (list.description || '') : '';
        document.getElementById('listPublic').checked = list ? !!list.isPublic : false;
        direPrive();
        // Audit AMEL-38 : etat des regles, si la liste en a.
        const regles = list?.rules || null;
        document.getElementById('listSmart').checked = !!regles;
        document.getElementById('listRules').hidden = !regles;
        document.querySelectorAll('#listRuleStatus input').forEach(i => {
            i.checked = !!(regles?.status || []).includes(i.value);
        });
        document.getElementById('listRuleCategory').value = regles?.category || '';
        document.getElementById('listRuleRating').value = regles?.minRating ? String(regles.minRating) : '';
        document.getElementById('listRuleInactif').value = regles?.inactifJours ? String(regles.inactifJours) : '';
        document.getElementById('listRuleNonLus').value = regles?.nonLusMin ? String(regles.nonLusMin) : '';
        document.getElementById('listRuleSourceActive').checked = !!regles?.sourceActive;
        apercu?.ouvrir(regles);
        setTimeout(() => document.getElementById('listName')?.focus(), 50);
    }
    function closeModal() { fenetreListe?.fermer(); }

    /** Le hub refuse le lien d'une liste publique tant que le PROFIL est privé, ce qu'il est au départ (C34). */
    async function profilPrive() {
        if (!window.API.lien?.('liste.html')) return false;   // sans PC, rien ne se partage
        try { return !!(await API.me.settings())?.privacy?.privateProfile; } catch (e) { return false; }
    }
    async function direPrive() {
        const zone = document.getElementById('listPriveAvis'), coche = document.getElementById('listPublic');
        const dire = coche.checked && await profilPrive();
        zone.textContent = dire && coche.checked ? 'Ton profil est privé : le lien ne s’ouvrira pour personne tant qu’il le reste.' : '';
    }
    // DS-04 : la boîte écrite dans la page passe par la fenêtre commune. Elle
    // n'était pas un dialogue : ni Échap, ni piège, et Tab partait dans la
    // page derrière le voile.
    let modale = null, fenetreListe = null, apercu = null;
    function wireModal() {
        const fond = document.getElementById('listModal');
        modale = fond?.querySelector('.list-modal');
        if (!modale) return;
        modale.setAttribute('role', 'dialog');
        modale.querySelector('#listModalTitle')?.setAttribute('data-titre', '');
        modale.querySelector('#listModalClose')?.addEventListener('click', closeModal);
        modale.querySelector('#listCancel')?.addEventListener('click', closeModal);
        modale.querySelector('#listSave')?.addEventListener('click', save);
        modale.querySelector('#listPublic')?.addEventListener('change', direPrive);
        modale.querySelector('#listSmart')?.addEventListener('change', (e) => {
            modale.querySelector('#listRules').hidden = !e.target.checked;
            apercu?.rafraichir();
        });
        apercu = window.MHListesApercu?.brancher(modale, reglesSaisies);
        fond.remove();
    }
    /** Les règles du formulaire, telles que le hub les attend. */
    function reglesSaisies() {
        const statuts = [...document.querySelectorAll('#listRuleStatus input:checked')].map(i => i.value);
        const cat = document.getElementById('listRuleCategory').value.trim();
        const source = document.getElementById('listRuleSource').value;
        const etiquette = document.getElementById('listRuleEtiquette').value;
        const note = document.getElementById('listRuleRating').value;
        const inactif = document.getElementById('listRuleInactif').value;
        const nonLus = document.getElementById('listRuleNonLus').value;
        const regles = {};
        if (statuts.length) regles.status = statuts;
        if (cat) regles.category = cat;
        if (source) regles.source = source;
        if (etiquette) regles.etiquette = etiquette;
        if (note) regles.minRating = +note;
        if (inactif) regles.inactifJours = +inactif;
        if (nonLus) regles.nonLusMin = +nonLus;
        if (document.getElementById('listRuleSourceActive').checked) regles.sourceActive = true;
        return regles;
    }
    async function save() {
        const champNom = document.getElementById('listName');
        const name = champNom.value.trim();
        // Le message va SOUS le champ, pas dans un toast : il nomme ainsi
        // le champ fautif, il ne s’efface pas tout seul, et il est annoncé.
        if (!name) { MH.champErreur?.(champNom, 'Donne un nom à ta liste'); return; }
        MH.champValide?.(champNom);
        const payload = {
            name,
            description: document.getElementById('listDesc').value.trim() || null,
            isPublic: document.getElementById('listPublic').checked,
        };
        // Audit AMEL-38 : `rules: null` retire les regles et rend la liste
        // ordinaire — le champ est donc TOUJOURS envoye, sinon decocher la case
        // n'aurait aucun effet.
        if (document.getElementById('listSmart').checked) {
            const regles = reglesSaisies();
            if (!Object.keys(regles).length) {
                MH.toast?.('Choisis au moins un critère, sinon la liste prendrait toute ta bibliothèque');
                return;
            }
            payload.rules = regles;
        } else {
            payload.rules = null;
        }
        const btn = document.getElementById('listSave');
        btn.disabled = true;
        try {
            if (editId) { await API.me.updateList(editId, payload); MH.toast?.('Liste mise à jour'); }
            else        { await API.me.createList(payload);        MH.toast?.('Liste créée'); }
            closeModal();
            load();
            if (payload.isPublic && await profilPrive()) {
                MH.bandeau('Ta liste est publique, mais ton profil est privé : le lien ne s’ouvre pas encore.',
                    { action: 'Régler mon profil', duree: 9000, onAction: () => { location.href = 'profil.html#confidentialite'; } });
            }
        } catch (e) { MH.toastErreur(e, { quoi: 'Liste non enregistrée.' }); }
        finally { btn.disabled = false; }
    }
})();
