// u.js — Profil public (u.html?u=username)
(function () {
    'use strict';

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('');
        const body = document.getElementById('upBody');
        const username = new URLSearchParams(location.search).get('u');
        if (!username) { body.innerHTML = vide('Profil introuvable', 'L’adresse ne dit pas de qui montrer le profil.'); return; }

        // ?preview=1 : voir son propre profil comme un inconnu (audit AMEL-62)
        const apercu = new URLSearchParams(location.search).get('preview') === '1';
        // Arrivée par un lien : sans la session, son propre profil privé
        // répondait « Ce profil est privé » à celui à qui il appartient.
        await (API.ready || Promise.resolve());
        let p;
        try {
            p = await API.users.profile(username, { preview: apercu });
            // ROB-03 : une réponse vide affichait une page « Profil de … ? » muette.
            if (!p || !p.username) throw Object.assign(new Error('Réponse du serveur incomplète'), { status: 502 });
        } catch (e) {
            // Seul un 404 dit que le profil n'existe pas. Réseau coupé ou
            // serveur en panne : le dire, avec « Réessayer ».
            if (e && e.status === 404) {
                body.innerHTML = vide('Profil introuvable', `Aucun utilisateur nommé « ${username} ».`);
            } else if (MH.poserEtatErreur) {
                MH.poserEtatErreur(body, e, { onRetry: () => location.reload() });
            } else {
                body.innerHTML = vide('Profil indisponible', (e && e.message) || 'Le serveur ne répond pas.');
            }
            return;
        }
        // A11Y-01 : le titre lu porte le pseudo. Sans ca, tous les profils
        // publics s'annoncent « Profil public ».
        const hA11y = document.getElementById('profilTitreA11y');
        if (hA11y) hA11y.textContent = `Profil de ${p.username || username}`;

        // Son propre profil se compose sur place (vitrine.js) ; un visiteur ne
        // télécharge pas ces réglages.
        if (p.isOwner && !p.preview) {
            try { await Promise.all([MH.charger('assets/js/vitrine.js'), MH.charger('assets/js/eventail.js'), MH.charger('assets/js/partage-qr.js')]); }
            catch (e) { MH.err?.('u.js', e); }
        }
        render(body, p);
    });

    const vide = (titre, m) => MH.html`<div class="up-msg"><h2>${titre}</h2><p>${m}</p>
        <a class="btn btn-secondary" href="accueil.html">Revenir à l’accueil</a></div>`.toString();

    const fiche = (m) => `serie.html?id=${encodeURIComponent(m.mangaId)}&source=${encodeURIComponent(m.source)}`;
    const couverture = (m) => MH.html`<img src="${MH.brut(MH.cover(m.cover, MH.placeholderCover(m.mangaId)))}" alt="" loading="lazy" decoding="async" data-repli="${MH.placeholderCover(m.mangaId)}">`;

    // ── L'affiche : la même que sur mon profil (profil-affiche.css) ──
    function affiche(p) {
        const depuis = p.memberSince ? MH.date(p.memberSince, 'mois') : '';
        const s = p.stats;
        const chiffres = s ? [[s.chapters, 'Chapitres lus'], [s.series, 'Séries lues'], [s.favorites, 'Séries suivies'], [s.streak, 'Jours d’affilée']] : [];
        // Le décor est ce que la personne montre d'elle : sa première série
        // épinglée, sinon la dernière de sa bibliothèque si elle est publique.
        const decor = [...(p.pins || []), ...(p.library || [])].find((m) => m.cover);
        const lettre = p.avatar || (p.username || '?')[0].toUpperCase();
        const photo = p.photo ? (API.base || '/api') + p.photo : /^https?:\/\//.test(lettre) ? lettre : '';   // CPT-14
        return MH.html`<section class="profil-hero affiche" aria-label="Profil de ${p.username}">
            <span class="decor" aria-hidden="true">${decor ? MH.html`<img src="${MH.brut(MH.cover(decor.cover, ''))}" alt="" data-repli="cacher">` : ''}</span>
            <div class="profil-hero-inner">
                <div class="profil-avatar-wrap"><div class="profil-avatar${photo ? ' a-photo' : ''}">${photo ? MH.html`<img src="${photo}" alt="">` : lettre}</div></div>
                <div class="profil-info">
                    <div class="profil-name-row"><div class="profil-name">${p.username}</div>${p.isOwner ? MH.html`<span class="profil-level">C’est toi</span>` : ''}</div>
                    ${depuis ? MH.html`<div class="profil-meta"><span class="profil-since">Membre depuis ${depuis}</span></div>` : ''}
                    ${p.bio ? MH.html`<p class="profil-bio">${p.bio}</p>` : ''}
                </div>
                ${chiffres.length ? MH.html`<div class="profil-stats">${chiffres.map(([n, mot]) => MH.html`<div class="profil-stat"><span class="profil-stat-num">${MH.nombre(n || 0)}</span><span class="profil-stat-label">${mot}</span></div>`)}</div>` : ''}
                ${p.isOwner ? MH.html`<div class="profil-actions"><button type="button" class="btn btn-ghost btn-sm" data-partager>${[MH.brut(MH.icon('envoi', 15)), 'Partager']}</button><a class="btn btn-ghost btn-sm" href="u.html?u=${encodeURIComponent(p.username)}&preview=1">Aperçu public</a></div>` : ''}
            </div>
        </section>`;
    }

    function render(body, p) {
        const V = p.isOwner && !p.preview ? window.MHVitrine : null;
        const parts = p.hidden ? '' : MH.html`${V && !(p.pins || []).length && p.sections?.pins ? V.vide() : couvertures('En vitrine', p.pins, V ? 'Modifier' : '')}${V && !(p.lists || []).length && p.sections?.lists ? V.porteListes() : listes(p.lists || [])}${succes(p.badges || [])}${couvertures('Bibliothèque', p.library)}`;
        body.innerHTML = MH.html`${affiche(p)}<div class="up-wrap${V ? ' up-deux' : ''}">${bandeauApercu(p)}<div class="up-principal">${parts}</div>${V ? V.panneau(p) : ''}</div>`.toString();
        const hero = body.querySelector('.profil-hero'), image = hero.querySelector('.decor img');
        if (image) window.MHCouleur?.teinter(hero, image);
        const zone = body.querySelector('.up-principal');
        if (p.hidden) MH.poserEtatVide(zone, { signe: ['守', 250], titre: 'Ce profil est privé', texte: `${p.username} garde ses lectures pour soi.`, actions: [{ libelle: 'Revenir à l’accueil', href: 'accueil.html' }] });
        // Rien à montrer : le dire, plutôt qu'une page vide.
        else if (!zone.children.length) MH.poserEtatVide(zone, { signe: ['棚', 32], titre: 'Rien à montrer pour l’instant', texte: V ? 'Tout est masqué pour l’instant : rouvre ce que tu veux montrer.' : `Les séries en vitrine et les listes publiques de ${p.username} apparaîtront ici.`, actions: [] });
        hero.querySelector('[data-partager]')?.addEventListener('click', () => {
            MH.partagerLien?.({ titre: 'Partager mon profil', url: `${location.origin}/u.html?u=${encodeURIComponent(p.username)}`, texte: p.username });
        });
        V?.brancher(body, p, (neuf, focus) => { render(body, neuf); body.querySelector(focus)?.focus({ preventScroll: true }); });
    }

    // Audit AMEL-62 : dire clairement qu'on regarde en tant qu'inconnu, et
    // comment en sortir. Le bandeau passe AVANT le cadenas : c'est quand tout
    // est masqué qu'on a besoin de savoir pourquoi et comment revenir.
    function bandeauApercu(p) {
        if (!p.preview) return '';
        return MH.html`<div class="up-apercu"><p><strong>Aperçu public.</strong> Voici ce que voit une personne qui n’est pas connectée.</p>
            <a class="btn btn-secondary btn-sm" href="u.html?u=${encodeURIComponent(p.username)}">Revenir à ma vue</a></div>`;
    }

    // Audit AMEL-63 : la vitrine passe en premier. C'est le seul contenu
    // choisi du profil ; les succès et les compteurs se remplissent tout seuls.
    const STATUTS = { reading: 'En cours', completed: 'Terminé', planned: 'À lire', paused: 'En pause', dropped: 'Abandonné' };
    function couvertures(titre, series, geste = '') {
        if (!series || !series.length) return '';
        return MH.html`<section class="up-part"><div class="up-tete"><h2>${titre} <span class="up-n">${series.length}</span></h2>${geste ? MH.html`<button type="button" class="btn btn-ghost btn-sm" data-vitrine aria-label="Modifier ma vitrine">${geste}</button>` : ''}</div>
            <ul class="up-couvs">${series.map((m) => MH.html`<li><a class="up-serie" href="${fiche(m)}">
                <span class="up-couv">${couverture(m)}</span>
                <span class="up-titre">${m.title}</span>${STATUTS[m.status] ? MH.html`<span class="up-statut">${STATUTS[m.status]}</span>` : ''}</a></li>`)}</ul></section>`;
    }

    // Les listes publiques, avec leurs trois premières couvertures.
    function listes(toutes) {
        if (!toutes.length) return '';
        return MH.html`<section class="up-part"><h2>Listes publiques <span class="up-n">${toutes.length}</span></h2>
            <ul class="up-listes">${toutes.map((l) => MH.html`<li><a class="up-liste" href="liste.html?id=${encodeURIComponent(l.id)}">
                <span class="up-pile" aria-hidden="true">${(l.covers || []).map((c) => MH.html`<span><img src="${MH.brut(MH.cover(c, ''))}" alt="" loading="lazy" data-repli="cacher"></span>`)}</span>
                <span class="up-liste-texte"><strong>${l.name}</strong>${l.description ? MH.html`<span class="up-liste-mot">${l.description}</span>` : ''}
                    <span class="up-statut">${l.items} série${l.items > 1 ? 's' : ''}</span></span></a></li>`)}</ul></section>`;
    }

    const ICONES = { first: 'book', reader100: 'target', reader1000: 'trophy', explorer: 'bookmark', collector: 'layers', critic: 'star', streak7: 'zap', streak30: 'flame' };
    function succes(obtenus) {
        if (!obtenus.length) return '';
        return MH.html`<section class="up-part"><h2>Succès <span class="up-n">${obtenus.length}</span></h2>
            <ul class="up-succes">${obtenus.map((b) => MH.html`<li><span aria-hidden="true">${MH.brut(MH.icon(ICONES[b.id] || 'award', 18))}</span>${b.name}</li>`)}</ul></section>`;
    }
})();
