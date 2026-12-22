// lecteur-reactions.js — SOC-07 : réagir à une planche, ou au chapitre entier
//
// Un signe au pinceau, un mot dessous. Le foyer ne le voit qu'une fois la
// planche lue : le hub trie, ici on n'affiche que ce qu'il rend.
//
// Rien à proposer sans compte, seul sur le hub, hors ligne ou en lecture
// privée : la zone reste vide, et le menu d'une planche garde ses entrées.
//
// `L` est l'état du lecteur, en LECTURE SEULE : seul chapitre.js le modifie.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.reactions = function (L) {
    'use strict';
    const MH = window.MH;
    const SIGNES = {
        rire:     { signe: ['笑', 78],  nom: 'Drôle' },
        surprise: { signe: ['驚', 175], nom: 'Surprenant' },
        larmes:   { signe: ['泣', 240], nom: 'Émouvant' },
        coeur:    { signe: ['愛', 5],   nom: 'J’adore' },
        frisson:  { signe: ['怖', 305], nom: 'Effrayant' },
        feu:      { signe: ['燃', 45],  nom: 'Intense' },
    };
    const vide = () => ({ foyer: false, visibles: true, miennes: {}, autres: [] });
    let etat = vide(), chapitre = null, fini = false, enCours = null;

    const cible = () => ({ manga: L.manga.id, source: window.API.sources.current, chapitre: L.currentChap.id });
    const possible = () => window.API.isLoggedIn() && L.manga && L.currentChap && !MH.isIncognito(L.manga.id);
    const teinter = (racine) => racine.querySelectorAll('[data-reaction]').forEach((el) => {
        const [signe, teinte] = SIGNES[el.dataset.reaction].signe;
        el.style.setProperty('--re-h', String(teinte));
        (el.querySelector('.re-signe') || el).dataset.signe = signe;
    });

    /** Les réactions du chapitre ouvert ; `auBout` les demande toutes. */
    async function charger(auBout = false) {
        const id = L.currentChap?.id;
        if (id !== chapitre) { chapitre = id; etat = vide(); fini = false; peindre(); }
        if (!possible()) return;
        if (auBout && fini) return enCours;   // déjà demandées : on attend la même réponse
        if (auBout) fini = true;
        enCours = demander(id, auBout);
        return enCours;
    }
    async function demander(id, auBout) {
        try {
            const r = await window.API.me.reactions({ ...cible(), page: L.currentPage, ...(auBout ? { fin: 1 } : {}) });
            if (chapitre !== id) return;
            etat = { ...vide(), ...r };
        } catch (e) { fini = false; return; }   // hors ligne, vieux hub : rien à proposer
        if (auBout) peindre();
    }

    /** Pose la réaction, ou la retire si c'était déjà celle-là. */
    async function reagir(page, reaction) {
        const avant = etat.miennes[page], nouvelle = avant === reaction ? '' : reaction, id = chapitre;
        const mettre = (r) => { if (r) etat.miennes[page] = r; else delete etat.miennes[page]; };
        mettre(nouvelle);
        peindre();
        try {
            const { manga, source, chapitre: chap } = cible(), n = parseFloat(L.currentChap.chapter);
            await window.API.me.reagir({ mangaId: manga, source, chapitre: chap, page, reaction: nouvelle, ...(isNaN(n) ? {} : { numero: n }) });
        } catch (e) {
            if (chapitre === id) { mettre(avant); peindre(); }
            MH.toastErreur(e);
        }
        return nouvelle;
    }

    // ── Au bout du chapitre ─────────────────────────────────
    const noms = (l) => (l.length > 3 ? `${l.slice(0, 2).join(', ')} +${l.length - 2}` : l.join(', '));

    /** Une vignette par planche qui a fait réagir, la mienne comprise. */
    function moments() {
        const par = new Map();
        const ajouter = (page, reaction, qui) => {
            if (!page || !L.pages[page - 1]) return;
            if (!par.has(page)) par.set(page, { page, reactions: [], membres: [] });
            const m = par.get(page);
            if (!m.reactions.includes(reaction)) m.reactions.push(reaction);
            for (const q of qui) if (!m.membres.includes(q)) m.membres.push(q);
        };
        for (const [p, r] of Object.entries(etat.miennes)) ajouter(+p, r, ['Toi']);
        for (const a of etat.autres) if (SIGNES[a.reaction]) ajouter(a.page, a.reaction, a.membres);
        return [...par.values()].sort((a, b) => a.page - b.page);
    }

    /** Les six tuiles du chapitre entier, avec ce qu'en dit le foyer. */
    function tuiles() {
        const autres = (r) => etat.autres.find((a) => !a.page && a.reaction === r)?.membres || [];
        return MH.html`${Object.entries(SIGNES).map(([r, s]) => MH.html`
            <button type="button" class="re-tuile" data-reaction="${r}" aria-pressed="${String(etat.miennes[0] === r)}">
                <span class="re-signe" aria-hidden="true"></span><span class="re-nom">${s.nom}</span>
                ${autres(r).length ? MH.html`<span class="re-qui">${noms(autres(r))}</span>` : ''}
            </button>`)}`;
    }
    /** Les mêmes tuiles, à poser ailleurs (la fin d'un chapitre lu en pages). */
    function choix() {
        if (!fini || !etat.foyer) return null;
        const el = document.createElement('div');
        el.className = 're-choix re-choix--ici';
        el.setAttribute('role', 'group');
        el.setAttribute('aria-label', 'Ce chapitre t’a fait quoi ?');
        el.innerHTML = tuiles().toString();
        teinter(el);
        el.addEventListener('click', (e) => { const t = e.target.closest('.re-tuile'); if (t) reagir(0, t.dataset.reaction); });
        return el;
    }

    /** Repeint sans perdre le focus : on choisit aussi au clavier. */
    function remplacer(el, html) {
        const actif = el.contains(document.activeElement) && document.activeElement.closest('.re-tuile')?.dataset.reaction;
        el.innerHTML = html.toString();
        teinter(el);
        if (actif) el.querySelector(`.re-tuile[data-reaction="${actif}"]`)?.focus({ preventScroll: true });
    }

    function peindre() {
        document.querySelectorAll('.re-choix--ici').forEach((el) => remplacer(el, tuiles()));
        let bloc = document.getElementById('readerReactions');
        if (!fini || !etat.foyer) { bloc?.remove(); return; }
        if (!bloc) {
            bloc = document.createElement('section');
            bloc.id = 'readerReactions';
            bloc.className = 'reader-reactions';
            bloc.setAttribute('aria-labelledby', 'reTitre');
            document.getElementById('readerNextChapter')?.after(bloc);
            bloc.addEventListener('click', (e) => {
                const t = e.target.closest('.re-tuile'), m = e.target.closest('[data-moment]');
                if (t) reagir(0, t.dataset.reaction);
                else if (m) window.goToPage?.(+m.dataset.moment);
            });
        }
        const l = moments();
        remplacer(bloc, MH.html`<h2 class="re-titre" id="reTitre">Ce chapitre t’a fait quoi ?</h2>
            <p class="re-aide">${etat.visibles
                ? 'Le foyer le voit une fois le chapitre lu. Pour une seule planche, garde le doigt dessus ou fais un clic droit.'
                : MH.html`Tu ne partages pas ton activité : le foyer ne voit pas tes réactions. <a href="parametres.html#segActiviteFoyer">Changer</a>`}</p>
            <div class="re-choix" role="group" aria-labelledby="reTitre">${tuiles()}</div>
            ${l.length ? MH.html`<h3 class="re-sous-titre">Les moments du chapitre</h3>
            <div class="re-moments">${l.map((m) => MH.html`
                <button type="button" class="re-moment" data-moment="${m.page}">
                    <span class="re-vignette"><img src="${MH.brut(MH.cover(L.pages[m.page - 1].urlSaver, L.pages[m.page - 1].url))}" alt="" loading="lazy">
                        <span class="re-pile">${m.reactions.slice(0, 3).map((r) => MH.html`<span class="re-sceau" data-reaction="${r}"></span>`)}</span></span>
                    <b>Page ${m.page}</b>${m.reactions.map((r) => MH.html`<span class="a11y-invisible">${SIGNES[r].nom}</span>`)}
                    <span class="re-qui">${noms(m.membres)}</span>
                </button>`)}</div>` : ''}`);
    }

    // ── Dans le menu d'une planche ──────────────────────────
    /** La rangée de signes en tête du menu, ou rien s'il n'y a personne à qui le dire. */
    function rangee(page, fermer) {
        if (!etat.foyer || !possible() || chapitre !== L.currentChap?.id) return null;
        const el = document.createElement('div');
        el.className = 're-rangee';
        el.setAttribute('role', 'group');
        el.setAttribute('aria-label', 'Réagir');
        el.innerHTML = MH.html`${Object.entries(SIGNES).map(([r, s]) => MH.html`
            <button type="button" role="menuitemradio" class="re-petit" data-reaction="${r}" aria-checked="${String(etat.miennes[page] === r)}" aria-label="${s.nom}" title="${s.nom}"><span class="re-signe" aria-hidden="true"></span></button>`)}`.toString();
        teinter(el);
        el.addEventListener('click', async (e) => {
            const b = e.target.closest('[data-reaction]');
            if (!b) return;
            e.stopPropagation();
            fermer();
            MH.toast(await reagir(page, b.dataset.reaction) ? `Réaction posée sur la page ${page}` : 'Réaction retirée');
        });
        return el;
    }

    return { charger, choix, rangee };
};
