// ============================================================
// clubs.js — lire à plusieurs, au même rythme (SOC-09)
// ------------------------------------------------------------
// Sans `?id=`, mes clubs et mes invitations. Avec, un club : l'étape en
// cours en grand, où en est chacun, puis le chemin des étapes. Chaque étape
// porte sa discussion, close tant qu'on ne l'a pas finie.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;
    const zone = /** @type {HTMLElement} */ (document.getElementById('clPage'));
    const params = new URLSearchParams(location.search);
    const id = params.get('id') || '';
    let E, favoris = [], club = null, ouverte = null;
    const quandMeme = new Set(), brouillons = new Map();

    const initiale = (nom) => ([...String(nom || '?').trim()][0] || '?').toUpperCase();
    const image = (c) => { const repli = MH.placeholderCover(c.titre); return MH.html`<img src="${MH.brut(c.cover ? MH.cover(c.cover, repli) : repli)}" alt="" loading="lazy" decoding="async">`; };
    const moiDans = (c) => c.membres.find((m) => m.moi) || {};
    const actifs = (c) => c.membres.filter((m) => m.accepte);
    const autresDe = (c) => MH.enumerer(actifs(c).filter((m) => !m.moi).map((m) => m.nom));
    const nomDe = (c) => c.nom || c.titre;
    const nomEtape = (e) => (e.nom ? MH.html`<span data-no-i18n>${e.nom}</span>` : MH.html`<span>${E.chapitres(e)}</span>`);
    const visages = (l) => MH.html`<span class="cl-visages" aria-hidden="true">${l.slice(0, 5).map((m) => MH.html`<i data-no-i18n${m.moi ? MH.brut(' class="est-moi"') : ''}>${initiale(m.nom)}</i>`)}${l.length > 5 ? MH.html`<i>+${l.length - 5}</i>` : ''}</span>`;
    const erreur = (e) => (e?.data?.error ? MH.toast(e.data.error, 4200) : MH.toastErreur(e));
    /** Une date dépassée se voit ; elle ne gronde pas. */
    const quand = (e) => (e.pour ? MH.html`<span class="cl-quand${E.ecart(E.jour(), e.pour) < 0 ? ' est-tard' : ''}">${E.echeance(e.pour, MH.date)}</span>` : '');
    const hote = (c) => (c.membres.find((m) => m.organise) || c.membres[0] || {}).nom || '';

    // ── Mes clubs ──
    function carte(c) {
        const rang = E.enCours(c.etapes, moiDans(c).chapitre), e = c.etapes[rang];
        return MH.html`<li><a class="cl-carte" href="?id=${c.id}">
            <span class="cl-couv">${image(c)}</span>
            <span class="cl-dit"><strong data-no-i18n>${nomDe(c)}</strong>
                ${e ? MH.html`<span class="cl-ou"><span>Étape ${rang + 1} sur ${c.etapes.length}</span></span><span class="cl-quoi">${nomEtape(e)}</span>${quand(e)}`
            : MH.html`<span class="cl-ou"><span>Tu as tout lu</span></span>`}
                ${visages(actifs(c))}${autresDe(c) ? MH.html`<span class="sr-only">Lu avec ${autresDe(c)}</span>` : ''}</span></a></li>`;
    }
    const invitation = (c) => MH.html`<li class="affiche cl-invite" data-club="${c.id}">
        <span class="decor" aria-hidden="true">${image(c)}</span><span class="cl-couv">${image(c)}</span>
        <div class="cl-dit"><p><b data-no-i18n>${hote(c)}</b> <span>t’invite à lire</span></p><h2 data-no-i18n>${c.titre}</h2>
            <p class="cl-ou"><span>${c.etapes.length > 1 ? `${c.etapes.length} étapes` : 'Une étape'}</span></p>
            <div class="cl-gestes"><button type="button" class="btn btn-primary" data-reponse="oui">Rejoindre</button><a class="btn btn-ghost" href="?id=${c.id}">Voir le club</a></div></div></li>`;
    function peindreTous(clubs) {
        const invites = clubs.filter((c) => c.role === 'invite'), miens = clubs.filter((c) => c.role !== 'invite');
        if (!clubs.length) {
            zone.innerHTML = '<div id="clVide"></div>';
            MH.poserEtatVide(document.getElementById('clVide'), {
                niveau: 1, signe: ['輪', 160], titre: 'Lire la même série, au même rythme',
                texte: 'Ouvre une série, puis le menu des trois points, et choisis « Lire à plusieurs ». Une étape par semaine, une discussion qui s’ouvre quand on l’a finie : personne ne raconte la suite.',
                actions: [{ libelle: 'Choisir une série', href: 'bibliotheque.html' }],
            });
            return;
        }
        zone.innerHTML = MH.html`<h1 class="titre-page">Clubs de lecture</h1>
            ${invites.length ? MH.html`<ul class="cl-invites" aria-label="Invitations">${invites.map(invitation)}</ul>` : ''}
            ${miens.length ? MH.html`<ul class="cl-cartes" aria-label="Mes clubs">${miens.map(carte)}</ul>` : ''}`.toString();
        zone.querySelectorAll('.cl-invite, .cl-carte').forEach((el) => window.MHCouleur?.teinter(el, el.querySelector('.cl-couv img')));
        zone.querySelectorAll('[data-reponse]').forEach((b) => b.addEventListener('click', () => rejoindre(b.closest('[data-club]').dataset.club, b)));
    }
    async function rejoindre(numero, bouton) {
        bouton.disabled = true;
        try { await window.API.me.repondreClub(numero, true); location.href = `?id=${numero}`; } catch (e) { erreur(e); bouton.disabled = false; }
    }

    // ── Un club ──
    function tete(c, rang) {
        const e = c.etapes[rang], invite = c.role === 'invite';
        const corps = invite ? MH.html`<p class="cl-sur"><b data-no-i18n>${hote(c)}</b> <span>t’invite à lire à plusieurs</span></p><h1 data-no-i18n>${nomDe(c)}</h1>
                <p class="cl-note">En rejoignant, chacun voit où en sont les autres dans cette série, et rien d’autre de ta bibliothèque.</p>
                <div class="cl-gestes"><button type="button" class="btn btn-primary" id="clOui">Rejoindre</button><button type="button" class="btn btn-ghost" id="clNon">Refuser</button></div>`
            : MH.html`<p class="cl-sur"><span>${e ? `Étape ${rang + 1} sur ${c.etapes.length}` : 'Tu as fini toutes les étapes'}</span></p><h1 data-no-i18n>${nomDe(c)}</h1>
                ${e ? MH.html`<p class="cl-quoi">${nomEtape(e)}${e.nom ? MH.html`<small>${E.chapitres(e)}</small>` : ''}</p>${quand(e)}` : ''}
                <div class="cl-gestes">${e ? MH.html`<button type="button" class="btn btn-primary" id="clLire">Continuer la lecture</button>` : ''}
                    <button type="button" class="btn btn-ghost btn-icon" id="clPlus" aria-label="Plus d’actions" title="Plus d’actions" aria-haspopup="menu">${MH.brut(MH.icon('points', 20))}</button></div>`;
        return MH.html`<a class="cl-retour" href="clubs.html">${MH.brut(MH.icon('gauche', 18))}<span>Tous les clubs</span></a>
            <header class="affiche cl-tete"><span class="decor" aria-hidden="true">${image(c)}</span>
            <a class="cl-couv" href="${fiche(c)}" aria-label="Ouvrir la fiche">${image(c)}</a><div class="cl-dit">${corps}</div></header>`;
    }
    /** La série dans MA bibliothèque, si je la lis dans une autre source. */
    const mienne = (c) => favoris.find((f) => f.mangaId === c.mangaId) || favoris.find((f) => (f.title || '').toLowerCase() === c.titre.toLowerCase()) || { mangaId: c.mangaId, source: c.source };
    const fiche = (c) => { const m = mienne(c); return `serie.html?id=${encodeURIComponent(m.mangaId)}&source=${encodeURIComponent(m.source || '')}`; };

    function peloton(c) {
        const premier = c.etapes[0].du, dernier = c.etapes[c.etapes.length - 1].au;
        const part = (n) => Math.max(0, Math.min(1, (n - premier + 1) / Math.max(1, dernier - premier + 1)));
        // Invité, on sait qui en est, pas encore où ils en sont.
        const invite = c.role === 'invite', titre = invite ? 'Qui en fait partie' : 'Où en est chacun';
        const l = c.membres.filter((m) => !(invite && m.moi)).sort((a, b) => (b.chapitre || 0) - (a.chapitre || 0));
        const ou = (m) => (!m.accepte ? 'Invitation envoyée' : invite ? (m.organise ? 'Organise le club' : 'Membre') : m.chapitre ? `Chapitre ${m.chapitre}` : 'Pas commencé');
        return MH.html`<section class="cl-gens" aria-labelledby="clGensTitre"><h2 id="clGensTitre">${titre}</h2>
            <ul>${l.map((m) => MH.html`<li${m.moi ? MH.brut(' class="est-moi"') : ''}><i class="cl-ini" aria-hidden="true" data-no-i18n>${initiale(m.nom)}</i>
                <span class="cl-qui">${m.moi ? 'Toi' : MH.html`<b data-no-i18n>${m.nom}</b>`}</span>
                <span class="cl-chap">${ou(m)}</span>
                ${m.chapitre === null ? '' : MH.html`<span class="cl-barre" aria-hidden="true" style="--p:${part(m.chapitre).toFixed(3)}"></span>`}</li>`)}</ul></section>`;
    }

    function etape(c, e, i, rang) {
        const lue = rang < 0 || i < rang, la = i === rang, oui = ouverte === e.au;
        const ici = actifs(c).filter((m) => E.enCours(c.etapes, m.chapitre) === i);
        const autres = ici.filter((m) => !m.moi).map((m) => m.nom);
        return MH.html`<li class="cl-etape${lue ? ' est-lue' : ''}${la ? ' est-la' : ''}${oui ? ' est-ouverte' : ''}"${la ? MH.brut(' aria-current="step"') : ''}>
            <span class="cl-numero" aria-hidden="true">${lue ? MH.brut(MH.icon('check', 18)) : String(i + 1)}</span>
            <article><h3><button type="button" aria-expanded="${String(oui)}" aria-controls="clMots${i}" data-etape="${e.au}">
                <span class="cl-nom">${nomEtape(e)}</span>
                <span class="cl-sous">${e.nom ? MH.html`<span>${E.chapitres(e)}</span>` : ''}${lue ? '' : quand(e)}</span>
                ${ici.length ? visages(ici) : ''}${autres.length ? MH.html`<span class="sr-only">${autres.length > 1 ? `${MH.enumerer(autres)} y sont` : `${autres[0]} y est`}</span>` : ''}
                ${e.messages ? MH.html`<span class="cl-combien">${MH.brut(MH.icon('comment', 16))}<span aria-hidden="true">${e.messages}</span><span class="sr-only">${e.messages > 1 ? `${e.messages} messages` : 'Un message'}</span></span>` : ''}
                <span class="cl-fleche" aria-hidden="true">${MH.brut(MH.icon('chevron', 18))}</span></button></h3>
                <div class="cl-mots" id="clMots${i}"${oui ? '' : MH.brut(' hidden')}></div></article></li>`;
    }

    function peindreUn() {
        const c = club, rang = E.enCours(c.etapes, moiDans(c).chapitre), invite = c.role === 'invite';
        document.title = `Inko — ${nomDe(c)}`;
        // Ouverte d'office : l'étape demandée, sinon la dernière finie, sinon celle en cours.
        if (ouverte === null && !invite) {
            const voulue = c.etapes.find((e) => String(e.au) === params.get('etape')) || c.etapes[(rang < 0 ? c.etapes.length : rang) - 1] || c.etapes[0];
            ouverte = voulue.au;
        }
        zone.innerHTML = MH.html`${tete(c, rang)}<div class="cl-corps">${peloton(c)}
            <section class="cl-chemin" aria-labelledby="clCheminTitre"><h2 id="clCheminTitre">Les étapes</h2>
                <ol>${invite ? c.etapes.map((e, i) => MH.html`<li class="cl-etape"><span class="cl-numero" aria-hidden="true">${i + 1}</span><article><h3 class="cl-seule"><span class="cl-nom">${nomEtape(e)}</span><span class="cl-sous">${e.nom ? MH.html`<span>${E.chapitres(e)}</span>` : ''}${quand(e)}</span></h3></article></li>`)
        : c.etapes.map((e, i) => etape(c, e, i, rang))}</ol></section></div>`.toString();
        const t = zone.querySelector('.cl-tete');
        window.MHCouleur?.teinter(t, t.querySelector('.cl-couv img'));
        if (ouverte !== null) discuter(ouverte);
    }

    // ── La discussion d'une étape ──
    const boiteDe = (au) => { const b = zone.querySelector(`[data-etape="${au}"]`); return b ? document.getElementById(b.getAttribute('aria-controls')) : null; };
    async function discuter(au) {
        const boite = boiteDe(au);
        if (!boite) return;
        if (!boite.firstChild) boite.innerHTML = '<div class="skeleton cl-attente" aria-hidden="true"></div>';
        try { peindreMots(boite, au, await window.API.me.motsDuClub(club.id, au, quandMeme.has(au))); }
        catch (e) { MH.poserEtatErreur(boite, e, { onRetry: () => { boite.innerHTML = ''; discuter(au); } }); }
    }
    function peindreMots(boite, au, r) {
        const e = club.etapes.find((x) => x.au === au);
        if (!r.ouverte) {
            boite.innerHTML = MH.html`<div class="cl-close"><span aria-hidden="true">${MH.brut(MH.icon('lock', 20))}</span>
                <p><b>${r.total > 1 ? `${r.total} messages t’attendent` : r.total ? 'Un message t’attend' : 'La discussion est fermée'}</b><span>Elle s’ouvre quand tu auras fini le chapitre ${e.au}.</span></p>
                ${r.total ? MH.html`<button type="button" class="btn btn-ghost btn-sm" data-quand-meme="${au}">Lire quand même</button>` : ''}</div>`.toString();
            return;
        }
        boite.innerHTML = MH.html`${r.messages.length ? MH.html`<ul class="cl-fil">${r.messages.map((m) => MH.html`<li${m.moi ? MH.brut(' class="est-moi"') : ''}>
                <i class="cl-ini" aria-hidden="true" data-no-i18n>${initiale(m.auteur)}</i>
                <div><p class="cl-de"><b${m.moi ? '' : MH.brut(' data-no-i18n')}>${m.moi ? 'Toi' : m.auteur}</b> <time datetime="${m.le}">${MH.relTime(m.le)}</time>
                    ${m.moi || club.role === 'organise' ? MH.html`<button type="button" class="btn btn-ghost btn-icon btn-sm" data-effacer="${m.id}" aria-label="Effacer ce message" title="Effacer ce message">${MH.brut(MH.icon('corbeille', 16))}</button>` : ''}</p>
                <p class="cl-texte" data-no-i18n>${m.texte}</p></div></li>`)}</ul>` : MH.html`<p class="cl-rien">Personne n’a encore écrit. À toi l’honneur.</p>`}
            <form class="cl-ecrire"><textarea class="champ" rows="2" maxlength="2000" required aria-label="Ton message sur cette étape" placeholder="Qu’en as-tu pensé ?"></textarea><button type="submit" class="btn btn-secondary">Envoyer</button></form>`.toString();
        boite.querySelector('textarea').value = brouillons.get(au) || '';
    }
    async function envoyer(form) {
        const champ = form.querySelector('textarea'), bouton = form.querySelector('button'), texte = champ.value.trim(), au = ouverte;
        if (!texte || bouton.disabled) return;
        bouton.disabled = true;
        try {
            const r = await window.API.me.ecrireAuClub(club.id, au, texte);
            brouillons.delete(au);
            club.etapes.find((x) => x.au === au).messages = r.messages.length;
            peindreMots(boiteDe(au), au, r);
            boiteDe(au).querySelector('textarea').focus();
        } catch (e) { erreur(e); bouton.disabled = false; }
    }
    async function effacer(mot) {
        if (!await MH.confirm('Les autres ne le verront plus.', { title: 'Effacer ce message ?', okText: 'Effacer', danger: true })) return;
        try { await window.API.me.effacerMotDuClub(club.id, mot); club.etapes.find((x) => x.au === ouverte).messages--; peindreUn(); } catch (e) { erreur(e); }
    }

    // ── Les gestes ──
    async function lire(bouton) {
        const m = mienne(club), fini = moiDans(club).chapitre || 0;
        bouton.disabled = true;
        try {
            const { results = [] } = await window.API.mangas.chaptersFor(m.source, m.mangaId, { lang: window.Storage?.getPref('readingLang') || 'fr,en' });
            const depart = Math.max(fini, club.etapes[0].du - 0.001);
            const suivant = results.filter((x) => parseFloat(x.chapter) > depart).sort((a, b) => parseFloat(a.chapter) - parseFloat(b.chapter))[0];
            location.href = suivant ? MH.readerHref(m.mangaId, suivant.id, m.source) : fiche(club);
        } catch (e) { location.href = fiche(club); }
        bouton.disabled = false;
    }
    async function situer() {
        const v = await MH.prompt('Le dernier chapitre que tu as fini, sur papier ou dans une autre application.', { title: 'Où en es-tu ?', value: String(moiDans(club).chapitre || ''), placeholder: 'Ex : 24', okText: 'Enregistrer' });
        if (v === null || v === undefined) return;
        const n = parseFloat(String(v).replace(',', '.'));
        if (!Number.isFinite(n) || n < 0) { MH.toast('Écris un numéro de chapitre.'); return; }
        try { club = (await window.API.me.situerClub(club.id, n)).club; ouverte = null; peindreUn(); } catch (e) { erreur(e); }
    }
    async function partir(supprimer) {
        const oui = supprimer
            ? await MH.confirm('Les étapes et toutes les discussions disparaissent, pour tout le monde.', { title: 'Supprimer ce club ?', okText: 'Supprimer', danger: true })
            : await MH.confirm(club.role === 'organise' && actifs(club).length > 1 ? 'Le plus ancien membre prendra la suite. Tes messages restent.' : 'Tes messages restent. Il faudra une nouvelle invitation pour revenir.', { title: 'Quitter ce club ?', okText: 'Quitter', danger: true });
        if (!oui) return;
        try { await (supprimer ? window.API.me.supprimerClub(club.id) : window.API.me.quitterClub(club.id)); location.href = 'clubs.html'; } catch (e) { erreur(e); }
    }
    async function menu(bouton) {
        try { if (!MH.menuContexte) await MH.charger('assets/js/menu-contexte.js'); } catch (e) { MH.toastErreur(e); return; }
        const r = bouton.getBoundingClientRect(), organise = club.role === 'organise';
        MH.menuContexte({ x: r.right, y: r.bottom, declencheur: bouton, titre: nomDe(club), entrees: [
            { libelle: 'Dire où j’en suis', ico: 'target', act: situer },
            { libelle: 'Ouvrir la fiche', ico: 'book', act: () => { location.href = fiche(club); } },
            ...(organise ? [{ libelle: 'Modifier le club', ico: 'crayon', act: modifier }] : []),
            { libelle: 'Quitter le club', ico: 'externe', act: () => partir(false) },
            ...(organise ? [{ libelle: 'Supprimer le club', ico: 'corbeille', danger: true, act: () => partir(true) }] : []),
        ] });
    }
    async function modifier() {
        try { if (!window.MHClubFeuille) await MH.charger('assets/js/clubs-creer.js'); } catch (e) { MH.toastErreur(e); return; }
        window.MHClubFeuille.changer(club, (c) => { club = c; ouverte = null; peindreUn(); });
    }
    async function repondre(accepte) {
        try {
            const r = await window.API.me.repondreClub(club.id, accepte);
            if (!accepte) { location.href = 'clubs.html'; return; }
            club = r.club; peindreUn(); MH.toast('Tu fais partie du club');
        } catch (e) { erreur(e); }
    }

    zone.addEventListener('click', (ev) => {
        const b = /** @type {HTMLElement} */ (ev.target).closest('button');
        if (!b || !club) return;
        if (b.dataset.etape) {
            ouverte = ouverte === Number(b.dataset.etape) ? NaN : Number(b.dataset.etape);
            peindreUn();
            /** @type {HTMLElement} */ (zone.querySelector(`[data-etape="${b.dataset.etape}"]`)).focus({ preventScroll: true });
        } else if (b.dataset.quandMeme) { quandMeme.add(Number(b.dataset.quandMeme)); discuter(Number(b.dataset.quandMeme)); }
        else if (b.dataset.effacer) effacer(b.dataset.effacer);
        else if (b.id === 'clLire') lire(b);
        else if (b.id === 'clPlus') menu(b);
        else if (b.id === 'clOui' || b.id === 'clNon') repondre(b.id === 'clOui');
    });
    zone.addEventListener('input', (ev) => { if (ev.target.matches('.cl-ecrire textarea')) brouillons.set(ouverte, ev.target.value); });
    zone.addEventListener('submit', (ev) => { ev.preventDefault(); envoyer(ev.target); });

    async function demarrer() {
        zone.innerHTML = '<div class="skeleton cl-chargement" aria-hidden="true"></div>';
        try {
            if (!id) { peindreTous((await window.API.me.clubs()).clubs || []); return; }
            [{ club }, favoris] = await Promise.all([window.API.me.club(id), window.API.me.favorites().catch(() => [])]);
            if (!club) throw Object.assign(new Error('Club introuvable'), { status: 404 });
            peindreUn();
        } catch (e) {
            if (e.status === 404) {
                MH.poserEtatVide(zone, id ? { niveau: 1, titre: 'Ce club n’est plus là', texte: 'Il a été supprimé, ou tu n’en fais plus partie.', actions: [{ libelle: 'Mes clubs', href: 'clubs.html' }] }
                    : { niveau: 1, signe: ['輪', 160], titre: 'Les clubs se lisent à plusieurs', texte: 'Il faut un PC qui héberge Inko, et un compte pour chacun.', actions: [{ libelle: 'Relier mon PC', href: 'parametres.html#cardTonPc' }] });
            } else MH.poserEtatErreur(zone, e, { niveau: 1, onRetry: demarrer });
        }
    }

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('bibliotheque');
        E = window.MHClubEtapes;
        await (window.API?.ready || Promise.resolve());
        if (!window.API.isLoggedIn()) { zone.innerHTML = MH.guestNotice(); return; }
        demarrer();
        // Revenir sur la page après un chapitre : la position a bougé, un message est peut-être arrivé.
        document.addEventListener('visibilitychange', async () => {
            if (document.hidden || !club || zone.contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA') return;
            try { club = (await window.API.me.club(club.id)).club || club; peindreUn(); } catch (e) { /* on garde ce qui est affiché */ }
        });
    });
})();
