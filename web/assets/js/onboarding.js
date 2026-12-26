// ============================================================
// onboarding.js — Visite guidée de première ouverture
// ------------------------------------------------------------
// S'affiche UNE fois, au premier lancement après installation
// (drapeau localStorage `inko_tour_done`), comme les grandes apps.
// Présente chaque page et le fonctionnement d'Inko en 7 étapes.
// Rejouable depuis Paramètres → « Revoir la visite guidée ».
// Chargé dynamiquement par global.js ; expose window.InkoTour.start().
// ============================================================
(function () {
    'use strict';

    const FLAG = 'inko_tour_done';
    // Audit AMEL-109 : quitter la visite posait le MEME drapeau que la
    // terminer — interrompre revenait donc a renoncer definitivement, sans
    // l'avoir demande. On distingue desormais les deux :
    //   · « Passer la visite » / derniere etape  -> terminee, on n'y revient pas
    //   · Echap, fermeture d'onglet, navigation  -> interrompue, on propose de
    //     reprendre a l'etape atteinte au prochain lancement
    const CLE_REPRISE = 'inko_tour_reprise';
    function memoriserPosition(i) {
        try { localStorage.setItem(CLE_REPRISE, String(i)); } catch (e) { /* stockage indisponible */ }
    }
    function oublierPosition() {
        try { localStorage.removeItem(CLE_REPRISE); } catch (e) { /* stockage indisponible */ }
    }
    function positionMemorisee() {
        try {
            const v = parseInt(localStorage.getItem(CLE_REPRISE) || '', 10);
            return Number.isInteger(v) && v > 0 ? v : 0;
        } catch (e) { return 0; }
    }

    // Trois écrans, pas sept : on n'explique pas une app à quelqu'un qui n'en
    // a pas encore vu une page. Le détail vient ensuite, par les astuces
    // contextuelles (une par écran, au moment où elle a un sens).
    // UXD-107 : trois faits par écran au lieu d'un paragraphe, dans le même
    // cadre que les conditions (premier-lancement.js).
    const SLIDES = [
        {
            scene: 'oies', titre: 'Tout ce que tu lis, au même endroit', sous: 'Mangas, webtoons, romans et classiques.',
            faits: [
                { ico: 'home', titre: 'Chez toi', texte: 'Ta bibliothèque et ta progression restent sur ton installation.' },
                { ico: 'lock', titre: 'Sans pub ni abonnement', texte: 'Pas de compte à créer, rien à payer.' },
                { ico: 'telephone', titre: 'Sur tous tes écrans', texte: 'PC, téléphone, tablette, liseuse : tu reprends où tu en étais.' },
            ],
        },
        {
            scene: 'pont', titre: 'Trouve, range, suis', sous: 'Ta bibliothèque se remplit au fil de tes envies.',
            faits: [
                { ico: 'search', titre: 'Cherche partout à la fois', texte: 'Un titre, et toutes tes sources répondent.' },
                { ico: 'folder', titre: 'Range à ta façon', texte: 'Par statut, par catégorie, dans tes propres listes.' },
                { ico: 'bell', titre: 'Suis sans y penser', texte: 'Inko vérifie les nouveaux chapitres et te prévient.' },
            ],
        },
        {
            scene: 'prunier', titre: 'Lis à ta façon', sous: 'Un lecteur pour les pages, un autre pour les mots.',
            faits: [
                { ico: 'book', titre: 'Page par page ou en continu', texte: 'Double page, sens manga, défilement webtoon, plein écran.' },
                { ico: 'moon', titre: 'Les romans à ton goût', texte: 'Police, papier, taille du texte, et lecture à voix haute.' },
                { ico: 'chart', titre: 'Tes notes et tes chiffres', texte: 'Ton journal et tes statistiques se remplissent pendant que tu lis.' },
            ],
            // HUB-01 : la visite présente, l'assistant règle. On le propose à
            // la fin, sans l'imposer.
            lien: { href: 'bienvenue.html', texte: 'Régler Inko pas à pas', detail: 'Langue, thème, sources, sauvegarde : six étapes.' },
        },
    ];

    const CSS = `
    /* La zone de clic d'une pastille est plus grande que son dessin (WCAG 2.2 :
       24 px au moins), et deux voisines ne se chevauchent pas. Le point est
       dessiné à part : au doigt, un bouton grandit, et le point avec lui. */
    .itr-dots{display:flex;gap:12px;margin-right:auto}
    .itr-dot{display:flex;align-items:center;justify-content:center;width:25px;min-width:0;height:44px;padding:0;border:0;background:none;cursor:pointer}
    .itr-dot::before{content:"";width:7px;height:7px;border-radius:var(--r-pastille);background:var(--border2);transition:background-color var(--transition2),width var(--transition2)}
    .itr-dot.on{width:40px}
    .itr-dot.on::before{width:22px;background:var(--accent)}
    .itr-dots{margin-left:-9px}
    .itr-skip,.itr-later{min-height:36px;padding:0 var(--sp-3);border:0;border-radius:var(--r-pastille);background:none;color:var(--text2);font:inherit;cursor:pointer}
    .itr-skip:hover,.itr-later:hover{background:var(--bg4);color:var(--text)}
    .itr-lien{display:grid;grid-template-columns:44px minmax(0,1fr) auto;align-items:center;gap:var(--sp-4);margin-top:var(--sp-5);padding:var(--sp-3) var(--sp-4) var(--sp-3) var(--sp-3);border-radius:var(--r-carte);background:var(--bg3);color:var(--text);text-decoration:none;transition:background var(--transition)}
    .itr-lien:hover{background:var(--bg4)}
    .itr-lien > .mh-icon{transform:rotate(-90deg)}
    .itr-lien b{display:block;font-size:var(--t-m)}
    .itr-lien small{color:var(--text2);font-size:var(--t-s)}
    .itr-anim .pl-corps > div,.itr-anim .pl-affiche h2,.itr-anim .pl-affiche p{animation:itrIn .32s ease both}
    @keyframes itrIn{from{opacity:0;transform:translateX(16px)}to{opacity:1;transform:none}}
    @media (max-width:860px){.itr-dots{gap:4px}}
    @media (prefers-reduced-motion:reduce){.itr-anim *{animation:none !important}}
    /* Astuce contextuelle (audit AMEL-111) : un mot au bas de la page, à
       l'encre pour se détacher de ce qu'il commente. */
    .itr-astuce{position:fixed;left:50%;bottom:24px;z-index:var(--plan-menu);width:max-content;max-width:min(560px,calc(100vw - 32px));
      display:flex;align-items:center;gap:var(--sp-4);padding:var(--sp-3) var(--sp-3) var(--sp-3) var(--sp-5);
      border-radius:var(--r-carte);background:var(--text);color:var(--bg);box-shadow:var(--shadow-3);
      font-size:var(--t-s);line-height:1.5;text-wrap:pretty;
      opacity:0;transform:translate(-50%,8px);translate:0 calc(-1 * var(--mh-dock-h, 0px));transition:opacity var(--transition2),transform var(--transition2)}
    .itr-astuce.on{opacity:1;transform:translate(-50%,0)}
    .itr-astuce-x{flex:none;min-height:40px;padding:0 var(--sp-4);border:0;border-radius:var(--r-controle);background:var(--bg);color:var(--text);font:inherit;font-weight:600;cursor:pointer}
    .itr-astuce-x:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
    @media (max-width:640px){.itr-astuce{width:calc(100vw - 24px);max-width:none;bottom:calc(var(--mh-barre-onglets,64px) + 12px);padding-left:var(--sp-4)}}
    @media (prefers-reduced-motion:reduce){.itr-astuce{transition:none}}
    html[data-encre] .itr-astuce{box-shadow:none}
    `;

    let idx = 0, veil = null, cadre = null;

    // `definitif` : true quand l'utilisateur a explicitement termine ou passe
    // la visite. Sinon on garde la position pour proposer une reprise.
    function done(definitif = true) {
        if (definitif) {
            try { localStorage.setItem(FLAG, '1'); } catch (e) { window.MH?.err?.('onboarding.js', e); }
            oublierPosition();
        } else {
            memoriserPosition(idx);
        }
        if (!veil) return;
        veil = null;
        cadre.fermer();
        document.removeEventListener('keydown', onKey);
    }

    function onKey(e) {
        // Echap est tenu par le piège ; il vaut « pas maintenant », pas
        // « plus jamais ». Restent les flèches, qui sont à la visite.
        // Entrée sur un bouton appartient au bouton : « Retour » avançait.
        const surUnGeste = /** @type {Element} */ (e.target).closest?.('button, a');
        if (e.key === 'ArrowRight' || (e.key === 'Enter' && !surUnGeste)) go(idx + 1);
        else if (e.key === 'ArrowLeft') go(idx - 1);
    }

    function go(n) {
        if (n >= SLIDES.length) return done();
        idx = Math.max(0, Math.min(SLIDES.length - 1, n));
        render();
    }

    function render() {
        const s = SLIDES[idx], MH = window.MH, dernier = idx === SLIDES.length - 1;
        cadre.remplir({
            scene: s.scene, titre: s.titre, sous: s.sous, premier: '.itr-next',
            haut: MH.html`<div class="pl-haut"><span>${`${idx + 1} sur ${SLIDES.length}`}</span>
                <button type="button" class="itr-later" title="La visite reprendra ici au prochain lancement">Plus tard</button>
                <button type="button" class="itr-skip">Passer la visite</button></div>`,
            corps: MH.html`${window.MHPremier.faits(s.faits)}${s.lien && !location.pathname.endsWith('/' + s.lien.href) ? MH.html`<a class="itr-lien" href="${s.lien.href}">
                <span class="pl-ico">${MH.brut(MH.icon('gear', 20))}</span><span><b>${s.lien.texte}</b><small>${s.lien.detail}</small></span>${MH.brut(MH.icon('chevron', 18))}</a>` : ''}`,
            bas: MH.html`<div class="itr-dots">${SLIDES.map((_, i) =>
                MH.html`<button type="button" class="itr-dot ${i === idx ? 'on' : ''}" data-i="${i}" aria-label="${`Étape ${i + 1}`}"${i === idx ? MH.brut(' aria-current="step"') : ''}></button>`)}</div>
                ${idx > 0 ? MH.html`<button type="button" class="btn btn-ghost itr-prev">Retour</button>` : ''}
                <button type="button" class="btn btn-primary itr-next">${dernier ? 'Commencer' : 'Suivant'}</button>`,
        });
        const un = (sel, act) => veil.querySelector(sel)?.addEventListener('click', act);
        un('.itr-skip', () => done(true));
        un('.itr-later', () => {
            done(false);
            MH.toast?.(`Visite mise en pause : elle reprendra à l’étape ${idx + 1}`);
        });
        un('.itr-next', () => go(idx + 1));
        un('.itr-lien', () => done(true));
        un('.itr-prev', () => go(idx - 1));
        veil.querySelectorAll('.itr-dot').forEach((d) => d.addEventListener('click', () => go(+d.dataset.i)));
    }

    // Quitter la page en pleine visite ne doit pas la faire disparaitre a
    // jamais : on note ou on en etait.
    window.addEventListener('pagehide', () => { if (veil) memoriserPosition(idx); });

    // Les astuces s'affichent aussi sans la visite : les styles doivent donc
    // être posés par l'une OU l'autre. Avant, une astuce montrée seule sortait
    // en texte brut sous le pied de page.
    function injecterStyles() {
        window.MH.poserStyle('itrStyles', CSS);
    }

    async function start() {
        if (veil) return;
        try { await window.MH.charger('assets/js/premier-lancement.js'); }
        catch (e) { window.MH?.err?.('onboarding.js', e); return; }   // la visite n'empêche pas de lire
        if (veil) return;
        injecterStyles();
        idx = Math.min(positionMemorisee(), SLIDES.length - 1);
        cadre = window.MHPremier.cadre({ classe: 'itr-veil itr-anim', etiquette: 'Visite guidée', surEchap: () => done(false) });
        veil = cadre.voile;
        render();
        document.addEventListener('keydown', onKey);
    }

    // ── Astuces contextuelles (audit AMEL-111) ──────────────
    // Sept ecrans AVANT d'avoir vu l'application ne se retiennent pas : on
    // explique le catalogue a quelqu'un qui n'a pas encore vu une couverture.
    // Chaque page porte donc sa propre astuce, montree la PREMIERE fois qu'on
    // y arrive — au moment ou elle a un sens et un referent a l'ecran.
    //
    // Elles sont independantes de la visite : la passer n'y renonce pas, et
    // les avoir vues n'empeche pas de rejouer la visite.
    const ASTUCES = {
        catalogue:    'Choisis une source dans la barre du haut, ou « Toutes » pour chercher partout à la fois.',
        bibliotheque: 'Filtre par statut, catégorie ou source. « Vérifier » cherche les nouveautés de tout ce que tu suis.',
        serie:        'Le bouton de bibliothèque range la série (statut, catégories, alertes) ; « ⋯ » regroupe le reste.',
        chapitre:     'Clique à gauche ou à droite pour tourner les pages. « S » ouvre les réglages, « F » passe en plein écran.',
        chapitreDoigt: 'Touche à gauche ou à droite pour tourner les pages.',
        lecture:      'Sélectionne une phrase pour la surligner ou l’annoter. « Aa » règle le papier, la police et la taille.',
        stats:        'Ton objectif hebdomadaire peut se caler sur ton rythme réel — le lien est sous la barre de progression.',
        profil:       "L'onglet Historique permet d'exporter ou de retirer des lectures, une par une.",
        notifications:'Règle la fréquence de vérification ici. Une série se met en sourdine depuis sa fiche, sans cesser de la suivre.',
    };
    const CLE_ASTUCES = 'inko_astuces_vues';
    function astucesVues() {
        try { return new Set(JSON.parse(localStorage.getItem(CLE_ASTUCES) || '[]')); }
        catch (e) { return new Set(); }
    }
    function marquerAstuceVue(page) {
        const v = astucesVues(); v.add(page);
        try { localStorage.setItem(CLE_ASTUCES, JSON.stringify([...v])); } catch (e) { /* stockage indisponible */ }
    }
    function afficherAstuce(page) {
        const doigt = window.matchMedia?.('(pointer: coarse)').matches;
        const texte = (doigt && ASTUCES[page + 'Doigt']) || ASTUCES[page];
        if (!texte || astucesVues().has(page)) return false;
        // « Mes fichiers » ou un livre audio allument l'onglet Bibliothèque sans en être la page.
        const ouverte = location.pathname.split('/').pop().replace(/\.html$/, '');
        if (ASTUCES[page] && ouverte && ouverte !== page) return false;
        // Jamais par-dessus la visite guidee : deux explications simultanees
        // n'en font aucune.
        // Ni par-dessus une feuille, un menu ou une fenêtre qu'on vient d'ouvrir.
        if (veil || document.querySelector('dialog[open], .pl-voile, .mh-feuille, .mh-contexte, .novel-settings-pop, .reader-settings-pop')) return false;
        // Ni sur une page d'erreur ou vide : elle en couvrait le bouton.
        if ([...document.querySelectorAll('.mh-etat-vide--oeuvre, .mh-etat-vide[role="alert"]')].some((e) => /** @type {HTMLElement} */ (e).offsetParent)) return false;
        marquerAstuceVue(page);
        injecterStyles();
        const el = document.createElement('div');
        el.className = 'itr-astuce';
        el.setAttribute('role', 'status');
        el.innerHTML = window.MH.html`<span class="itr-astuce-txt">${texte}</span>
            <button type="button" class="itr-astuce-x">Compris</button>`.toString();
        document.body.appendChild(el);
        const fermer = () => { el.classList.remove('on'); setTimeout(() => el.remove(), 250); };
        el.querySelector('.itr-astuce-x').onclick = fermer;
        void el.offsetWidth; el.classList.add('on');
        // Se retire seule : une astuce lue qui reste devient un encombrement.
        setTimeout(fermer, 12000);
        // Elle s'efface dès qu'on se sert de la page : elle couvrait les commandes (MOB-15).
        const servie = (ev) => {
            if (ev.type === 'pointerdown' ? el.contains(ev.target) : Math.abs(window.scrollY - depart) < 24) return;
            window.removeEventListener('scroll', servie); document.removeEventListener('pointerdown', servie, true);
            fermer();
        };
        const depart = window.scrollY;
        window.addEventListener('scroll', servie, { passive: true });
        document.addEventListener('pointerdown', servie, true);
        return true;
    }

    window.InkoTour = {
        start,
        seen: () => { try { return !!localStorage.getItem(FLAG); } catch (e) { return true; } },
        astuce: afficherAstuce,
    };

    // Premier lancement : démarre tout seul (une seule fois)
    if (!window.InkoTour.seen()) {
        // Après les conditions, et une fois la page posée.
        const boot = () => setTimeout(() => Promise.resolve(window.InkoConditions).then(start), 600);
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
        else boot();
    }
})();
