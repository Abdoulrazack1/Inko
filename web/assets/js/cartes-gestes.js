// ============================================================
// cartes-gestes.js — appui long et balayages sur les cartes
// ------------------------------------------------------------
// Audit IX.6. Sur bureau, une carte offre ses actions AU SURVOL : le cœur
// apparaît, la surcouche « Lire » se lève. Au doigt, le survol n'existe pas —
// ces boutons sont donc soit invisibles, soit affichés en permanence par-dessus
// une couverture de 109 px, où on les touche en voulant ouvrir la série.
//
// Le CSS les retire (global.css, sous `hover: none`). Ce module rend les mêmes
// actions autrement :
//
//   appui long           menu contextuel + vibration courte
//   balayage à droite    marquer la série lue      fond vert, ✓
//   balayage à gauche    télécharger le prochain   fond bleu, ↓
//
// ── Les deux balayages sont ANNULABLES ──────────────────────
//
// Non par principe, mais parce qu'on les déclenche par accident : le geste de
// balayage et le geste de défilement partent du même doigt, au même endroit.
// « Marquer la série lue » efface la frontière entre lu et non lu — la donnée
// la plus longue à reconstituer, et celle qu'aucune source ne peut redonner.
//
// L'annulation est EXACTE : on ne démarque que les chapitres que ce geste a
// marqués. Le marquage en masse existant (bibliothèque, « Tout lu ») envoie
// tous les chapitres sans regarder lesquels étaient déjà lus ; annuler cela
// aurait effacé aussi des lectures antérieures. On calcule donc l'écart avant
// d'écrire.
//
// Aucun gestionnaire en ligne : la CSP de l'app installée les bloque (DESK-01).
(function () {
    'use strict';
    if (window.MH?.cartesGestes) return;

    // Les GESTES sont inertes au pointeur fin, et volontairement : un « appui
    // long » à la souris est un clic qu'on ne relâche pas. Le MENU, lui, s'ouvre
    // aussi au clic droit et à la touche Menu, sur les cartes de la bibliothèque
    // (BIB-05) et sur celles qui proposent, pour « Pas intéressé » (DEC-05).
    // Maj + clic droit rend le menu du navigateur.
    const TACTILE = !!window.matchMedia && matchMedia('(hover: none)').matches;

    const CARTES = '.manga-card, .lib2-card';
    const APPUI_LONG = 500;   // ms avant que l'appui devienne un menu
    const TOLERANCE = 10;     // px de dérive tolérée pendant l'appui long
    const ENGAGEMENT = 14;    // px avant de décider que c'est un balayage
    const SEUIL_MIN = 90;     // px, plancher du seuil de déclenchement

    function styles() {
        window.MH.poserStyle('mh-gestes-css', `
        /* touch-action: pan-y dit au navigateur que le défilement VERTICAL lui
           appartient et que l'horizontal est à nous. Sans ça, il faudrait
           annuler l'événement pour empêcher la page de partir de côté — donc un
           écouteur NON passif sur chaque touchmove, donc un défilement saccadé
           sur toute la grille, pour un geste qui sert rarement. */
        ${CARTES.split(',').map(s => s.trim() + '{touch-action:pan-y}').join('')}

        /* Une seule variable porte le déplacement : tous les enfants suivent.
           L'alternative — déplacer la carte elle-même — obligerait à
           l'envelopper dans un conteneur pour loger le fond derrière, donc à
           modifier le balisage de trois pages. */
        .mh-carte-glisse > *:not(.mh-carte-fond){transform:translateX(var(--mh-dx,0))}
        .mh-carte-glisse.mh-carte-retour > *:not(.mh-carte-fond){transition:transform var(--transition2)}

        .mh-carte-fond{position:absolute;top:0;right:0;bottom:0;left:0;
            z-index:0;display:flex;align-items:center;padding:0 16px;
            border-radius:inherit;color:var(--sur-aplat-fixe);font-size:var(--t-xl);font-weight:700;
            opacity:.55;transition:opacity var(--transition)}
        .mh-carte-fond.arme{opacity:1}
        .mh-carte-fond.droite{background:var(--green);justify-content:flex-start}
        .mh-carte-fond.gauche{background:var(--blue);justify-content:flex-end}
        /* Au-delà du seuil, l'icône grossit : c'est le seul moyen de savoir,
           AVANT de relâcher, que l'action partira. */
        .mh-carte-fond span{display:block;transform:scale(.8);transition:transform var(--transition)}
        .mh-carte-fond.arme span{transform:scale(1.15)}

        .mh-menu-carte{display:flex;flex-direction:column;gap:2px;margin:-6px -4px}
        .mh-menu-carte button{display:flex;align-items:center;gap:12px;
            min-height:52px;padding:0 12px;width:100%;
            background:transparent;border:0;border-radius:10px;
            color:var(--text);font-family:inherit;font-size:var(--t-m);
            text-align:left;cursor:pointer}
        .mh-menu-carte button:active{background:var(--bg3)}
        .mh-menu-carte button[disabled]{opacity:.5}
        .mh-menu-carte .mh-menu-ico{flex:0 0 22px;text-align:center;font-size:var(--t-l);color:var(--text3)}
        .mh-menu-carte .mh-menu-danger{color:var(--hanko)}`);
    }

    // ── Ce que la carte sait d'elle-même ────────────────────
    function contexte(carte) {
        const lien = carte.matches('a') ? carte : carte.querySelector('a[href*="serie.html"]');
        const href = lien ? lien.getAttribute('href') : null;
        let source = carte.dataset.src || '';
        if (!source && href) {
            const q = href.split('?')[1] || '';
            source = new URLSearchParams(q).get('source') || '';
        }
        return {
            carte,
            id: carte.dataset.mangaId || '',
            source: source || window.API?.sources?.current || '',
            titre: (carte.querySelector('.manga-card-title, .lib2-title')?.textContent || '').trim(),
            href,
        };
    }

    function langue() {
        return window.Storage?.getPref?.('readingLang') || 'fr,en';
    }

    // Le numéro de chapitre n'est pas un nombre : « 12.5 », « 12v2 », « Extra ».
    // On trie sur ce qu'on peut lire, et ce qu'on ne peut pas lire va à la fin —
    // un hors-série n'est pas « le prochain à lire ».
    function numero(c) {
        const n = parseFloat(String(c.chapter ?? '').replace(',', '.'));
        return Number.isFinite(n) ? n : Infinity;
    }

    async function chapitres(ctx) {
        const d = await API.mangas.chaptersFor(ctx.source, ctx.id, { lang: langue() });
        return (d.results || []).slice().sort((a, b) => numero(a) - numero(b));
    }

    async function dejaLus(mangaId) {
        try {
            const tout = await API.me.readChapters();
            return new Set((tout?.[mangaId] || []).map(c => c.chapterId));
        } catch (e) { window.MH?.err?.('cartes-gestes.js', e); return new Set(); }
    }

    function connecte() {
        if (window.API?.isLoggedIn?.()) return true;
        MH.bandeau('Connecte-toi pour utiliser ce geste.');
        return false;
    }

    // Les motifs et le réglage qui les coupe sont dans vibrations.js.
    const vibrer = (genre) => window.MH.vibrer?.(genre);

    // ── Balayage à droite : marquer la série lue ────────────
    async function marquerSerieLue(ctx) {
        if (!connecte()) return;
        const b = MH.bandeau(`« ${ctx.titre || 'Série'} » — lecture des chapitres…`, { duree: 60000 });
        try {
            const [liste, lus] = await Promise.all([chapitres(ctx), dejaLus(ctx.id)]);
            // L'ÉCART, pas la liste entière : sans ça, « Annuler » démarquerait
            // aussi ce qui était lu avant le geste.
            const nouveaux = liste.filter(c => !lus.has(c.id));
            b.fermer();
            if (!liste.length)   { MH.bandeau('Aucun chapitre trouvé pour cette série.'); return; }
            if (!nouveaux.length) { MH.bandeau('Cette série est déjà entièrement lue.'); return; }

            await API.me.markChaptersBulk(ctx.id, nouveaux.map(c => ({ chapterId: c.id, chapter: c.chapter })));
            majPastille(ctx.carte, 0);

            MH.bandeau(`${nouveaux.length} chapitre(s) marqué(s) lu(s)`, {
                action: 'Annuler',
                duree: 5000,      // IX.6 : cinq secondes, le temps de réaliser
                onAction: async () => {
                    try {
                        await API.me.unmarkChaptersBulk(ctx.id, nouveaux.map(c => c.id));
                        MH.bandeau('Marquage annulé.');
                    } catch (e) { MH.bandeau(MH.phraseErreur(e, 'Annulation impossible.')); }
                },
            });
        } catch (e) {
            b.fermer();
            window.MH?.err?.('cartes-gestes.js', e);
            MH.bandeau(MH.phraseErreur(e, 'La série n’a pas été marquée.'));
        }
    }

    // ── Balayage à gauche : télécharger ─────────────────────
    // Le PROCHAIN chapitre non lu, pas la série. Une série fait couramment
    // plusieurs gigaoctets ; la lancer d'un balayage — geste qu'on fait par
    // accident — remplirait l'appareil sans qu'on l'ait demandé. Et ce qu'on
    // veut avant le métro, c'est la suite, pas l'intégrale.
    async function telechargerProchain(ctx) {
        if (!window.Downloads) { MH.bandeau('Téléchargement indisponible sur cette page.'); return; }
        const b = MH.bandeau(`« ${ctx.titre || 'Série'} » — recherche du prochain chapitre…`, { duree: 60000 });
        try {
            const liste = await chapitres(ctx);
            if (!liste.length) { b.fermer(); MH.bandeau('Aucun chapitre trouvé pour cette série.'); return; }
            const lus = await dejaLus(ctx.id);
            let cible = liste.find(c => !lus.has(c.id));
            // Tout est lu : on propose le dernier paru, qui est ce qu'on
            // relirait — plutôt que de ne rien faire sans rien dire.
            if (!cible) cible = liste[liste.length - 1];

            if (await window.Downloads.has(cible.id)) {
                b.fermer();
                MH.bandeau(`Ch. ${cible.chapter ?? '?'} est déjà téléchargé.`);
                return;
            }

            const d = await API.mangas.pages(cible.id);
            const pages = d.pages || [];
            if (!pages.length) throw new Error('aucune page renvoyée par la source');

            await window.Downloads.download({
                mangaId: ctx.id, chapterId: cible.id, chapterNum: cible.chapter,
                mangaTitle: ctx.titre, cover: null, source: ctx.source,
            }, pages, (fait, total) => {
                const t = document.querySelector('#mh-bandeau .mh-bandeau-txt');
                if (t) t.textContent = `Ch. ${cible.chapter ?? '?'} — ${fait}/${total} planches`;
            });

            b.fermer();
            MH.bandeau(`Ch. ${cible.chapter ?? '?'} disponible hors ligne`, {
                action: 'Annuler',
                duree: 5000,
                onAction: async () => {
                    try {
                        await window.Downloads.remove(cible.id);
                        MH.bandeau('Téléchargement supprimé.');
                    } catch (e) { MH.bandeau(MH.phraseErreur(e, 'Suppression impossible.')); }
                },
            });
        } catch (e) {
            b.fermer();
            window.MH?.err?.('cartes-gestes.js', e);
            MH.bandeau(MH.phraseErreur(e, 'Téléchargement impossible.'));
        }
    }

    // La pastille « non lu » vit dans le CSS et se lit sur l'attribut : la
    // remettre à jour ici évite qu'elle contredise l'écran juste après le geste.
    function majPastille(carte, n) {
        if (!carte) return;
        if (n > 0) carte.setAttribute('data-non-lu', String(n));
        else carte.removeAttribute('data-non-lu');
    }

    // ── Ranger UNE série ────────────────────────────────────
    // Les catégories existaient déjà — colonne, API, filtres, action groupée —
    // mais on ne pouvait en assigner une qu'en passant en mode sélection, puis
    // en cochant, puis en ouvrant la barre d'actions. Trois gestes pour ranger
    // une série qu'on a sous le doigt.
    async function ranger(ctx) {
        if (!connecte()) return;
        try {
            // On propose les catégories DÉJÀ utilisées : c'est le cas courant,
            // et les retaper à l'identique en créerait des doublons à une faute
            // près — « Shonen » et « shonen » seraient deux rangements.
            let existantes = [];
            try {
                const favs = await API.me.favorites();
                existantes = [...new Set((favs || []).map(f => f.category).filter(Boolean))].sort();
            } catch (e) { window.MH?.err?.('cartes-gestes.js', e); }

            const aide = existantes.length
                ? `Catégories existantes : ${existantes.join(', ')}.
Laisse vide pour retirer la catégorie.`
                : 'Laisse vide pour retirer la catégorie.';
            const cat = await MH.prompt(`Ranger « ${ctx.titre || 'cette série'} »`,
                { message: aide, placeholder: 'ex. À lire, Terminé 2026…', okText: 'Ranger' });
            if (cat === null) return;      // annulé — différent d'une chaîne vide

            const valeur = String(cat).trim();
            await API.me.setCategory(ctx.id, { category: valeur || null });
            MH.bandeau(valeur ? `Rangée dans « ${valeur} »` : 'Catégorie retirée');
        } catch (e) {
            window.MH?.err?.('cartes-gestes.js', e);
            MH.bandeau(MH.phraseErreur(e, 'Rangement impossible.'));
        }
    }

    // ── « Pas intéressé » (DEC-05) ──────────────────────────
    // La carte disparaît tout de suite ; le bandeau la remet à sa place.
    function pasInteresse(ctx) {
        const M = window.MH.masquage;
        const carte = ctx.carte, parent = carte.parentNode, suivant = carte.nextSibling;
        M.masquerOeuvre({ source: ctx.source, id: ctx.id, titre: ctx.titre });
        carte.remove();
        MH.bandeau(`« ${ctx.titre || 'Cette série'} » ne sera plus proposée`, {
            action: 'Annuler',
            duree: 6000,
            onAction: () => {
                M.retablirOeuvre(ctx.source, ctx.id);
                if (parent) parent.insertBefore(carte, suivant && suivant.parentNode === parent ? suivant : null);
            },
        });
    }

    // Fermer le menu rend son entrée d'historique par un `history.back()`,
    // qui n'aboutit qu'au `popstate` suivant. Une surcouche ouverte AVANT
    // (aperçu, invite) poussait la sienne entre les deux : le retour en
    // attente la consommait, et la fermeture suivante quittait la page.
    function apresRetour(fn) {
        let fait = false;
        const lancer = () => { if (fait) return; fait = true; window.removeEventListener('popstate', lancer); fn(); };
        window.addEventListener('popstate', lancer);
        setTimeout(lancer, 300);
    }

    // ── Appui long : le menu ────────────────────────────────
    /** @param {{x: number, y: number}} [point] à la souris : un menu à cet endroit, pas une feuille. */
    async function menu(ctx, point) {
        if (!point && !window.MH?.feuille) return;     // page sans feuille.js : les balayages restent
        const boite = document.createElement('div');
        boite.className = 'mh-menu-carte';
        boite.setAttribute('role', 'menu');
        boite.setAttribute('aria-label', ctx.titre || 'Série');

        // Le favori passe par le BOUTON de la carte, pas par une seconde
        // implémentation : c'est déjà un point unique (global.js) qui gère
        // l'état, l'infobulle, `aria-pressed`, le cache et le retour arrière en
        // cas d'échec. Le dupliquer ici, c'est signer le prochain écart.
        const coeur = ctx.carte.querySelector('.card-fav-btn[data-fav]');
        const estFav = coeur?.classList.contains('is-fav');
        const listes = ctx.carte.querySelector('.card-list-btn[data-addlist]');

        // La catégorie n'a de sens que pour une série DÉJÀ dans la bibliothèque :
        // une œuvre du catalogue qu'on n'a pas encore ajoutée n'a rien à ranger.
        const dansLaBiblio = ctx.carte.matches('.lib2-card');
        const epingle = ctx.carte.querySelector('.lib2-pin'), retirer = ctx.carte.querySelector('.lib2-del');

        // Clic droit sur une des séries choisies : le menu vaut pour toutes.
        const S = window.MHSelection;
        const lot = S?.actif() ? S.choisis() : [];
        const faire = (id) => () => S.faire(id, ctx.carte);
        const entrees = point && lot.length > 1 && lot.includes(ctx.id) ? [
            { ico: 'coches', libelle: 'Marquer lu', act: faire('lu') },
            { ico: 'download', libelle: 'Télécharger…', act: faire('telecharger') },
            { ico: 'bookmark', libelle: 'Ajouter à une liste', act: faire('liste') },
            { ico: 'folder', libelle: 'Catégorie…', act: faire('categorie') },
            { ico: 'book', libelle: 'Statut…', act: faire('statut') },
            { ico: 'pin', libelle: 'Étiquettes…', act: faire('etiquettes') },
            null,
            { ico: 'corbeille', libelle: 'Retirer', danger: true, act: faire('retirer') },
            { ico: 'interdit', libelle: 'Tout désélectionner', act: () => S.quitter() },
        ] : [
            !!ctx.href && { ico: 'book', libelle: 'Ouvrir la série', act: () => { window.location.href = ctx.href; } },
            !TACTILE && !!ctx.href && !window.__TAURI__ && { ico: 'externe', libelle: 'Ouvrir dans un nouvel onglet', act: () => { window.open(ctx.href, '_blank', 'noopener'); } },
            window.MH.apercuRapide && ctx.id && { ico: 'oeil', libelle: 'Aperçu rapide', act: () => window.MH.apercuRapide.ouvrir(ctx) },
            null,
            epingle && { ico: 'pin', libelle: epingle.classList.contains('on') ? 'Désépingler' : 'Épingler en haut', act: () => epingle.click() },
            dansLaBiblio && { ico: 'folder', libelle: 'Ranger dans une catégorie', act: () => ranger(ctx) },
            dansLaBiblio && window.MH.archivage && ctx.id && { ico: 'layers', libelle: 'Saga et ordre de lecture…', act: () => window.MH.archivage.saga(ctx.id) },
            // BIB-20 : archiver plutôt que retirer, quand la page sait le faire.
            dansLaBiblio && window.MH.archivage && ctx.id && {
                ico: 'archive', libelle: window.MH.archivage.estArchivee(ctx.id) ? 'Rendre à la bibliothèque' : 'Archiver',
                act: () => window.MH.archivage.basculer(ctx.id),
            },
            coeur && {
                ico: 'heart',
                libelle: estFav ? 'Retirer des favoris' : 'Ajouter aux favoris',
                danger: estFav,
                act: () => coeur.click(),
            },
            listes && { ico: 'plus', libelle: 'Ajouter à une liste', act: () => listes.click() },
            !listes && dansLaBiblio && window.MHSelection && { ico: 'plus', libelle: 'Ajouter à une liste', act: () => window.MHSelection.lister([ctx.id]) },
            point && S && dansLaBiblio && { ico: 'plus', libelle: S.choisis().includes(ctx.id) ? 'Désélectionner' : 'Sélectionner', act: () => S.basculer(ctx.id, ctx.carte) },
            null,
            { ico: 'download', libelle: 'Télécharger le prochain chapitre', act: () => telechargerProchain(ctx) },
            !dansLaBiblio && window.MH.masquage && ctx.id && { ico: 'interdit', libelle: 'Pas intéressé', act: () => pasInteresse(ctx) },
            { ico: 'check', libelle: 'Marquer la série comme lue', act: () => marquerSerieLue(ctx) },
            retirer && null,
            retirer && { ico: 'corbeille', libelle: 'Retirer de ma bibliothèque', danger: true, act: () => retirer.click() },
        ].filter((e) => e || e === null);   // `null` : un trait, à la souris

        if (point) {
            try { await window.MH.charger('assets/js/menu-contexte.js'); }
            catch (e) { window.MH.err?.('cartes-gestes.js', e); return; }
            const n = lot.length;
            return window.MH.menuContexte({ entrees, x: point.x, y: point.y, declencheur: ctx.carte,
                titre: entrees[0].libelle === 'Marquer lu' ? `${n} séries` : ctx.titre || 'Série' });
        }

        const f = MH.feuille({
            titre: ctx.titre || 'Série',
            hauteur: 'rapide',
            contenu: boite,
        });

        for (const e of entrees.filter(Boolean)) {
            const b = document.createElement('button');
            b.type = 'button';
            b.setAttribute('role', 'menuitem');
            if (e.danger) b.className = 'mh-menu-danger';
            const i = document.createElement('span');
            i.className = 'mh-menu-ico';
            i.innerHTML = window.MH.icon(e.ico, 18);
            const t = document.createElement('span');
            t.textContent = e.libelle;
            b.appendChild(i); b.appendChild(t);
            b.addEventListener('click', () => { f.fermer(); apresRetour(e.act); });
            boite.appendChild(b);
        }
        // DS-05 : flèches, Début/Fin, une lettre. Échap et le retour du focus
        // restent à la feuille, qui les tient déjà.
        window.MH.menuClavier?.(boite, null, () => f.fermer());
        return f;
    }

    /* ── Les deux balayages sont réassignables ───────────────
       Ils étaient écrits en dur : `dx > 0 ? marquerSerieLue :
       telechargerProchain`, et l'icône du fond avec. Or un balayage se
       fait par réflexe, et le réflexe de chacun ne va pas dans le même
       sens — quelqu'un qui lit en ligne téléchargera rarement, quelqu'un
       qui prépare un trajet ne marquera presque jamais une série lue
       d'un geste.

       Le CATALOGUE des gestes — identifiants, libellés, défauts, et la
       lecture de la préférence — vit dans `global.js` : la page des
       réglages doit le lire, et elle ne charge pas ce module-ci, qui ne
       sert que là où il y a des cartes. Ici vivent les IMPLÉMENTATIONS,
       rangées par identifiant. */
    const ACTIONS_GESTE = {
        lue:         (c) => marquerSerieLue(c),
        telecharger: (c) => telechargerProchain(c),
        favori:      (c) => basculerFavori(c),
        liste:       (c) => ouvrirListes(c),
        aucun:       null,
    };

    function actionGeste(id) {
        const choix = window.MH?.gestesCartes?.choix?.(id) || 'aucun';
        return {
            ico: window.MH?.gestesCartes?.ico?.(choix) || '',
            act: ACTIONS_GESTE[choix] || null,
        };
    }

    // Les deux actions que le balayage peut désormais viser et qui ne
    // vivaient que dans le menu : on passe par les BOUTONS de la carte,
    // qui tiennent déjà l'état, l'étiquette et le retour arrière.
    function basculerFavori(ctx) {
        const coeur = ctx.carte?.querySelector('.card-fav-btn[data-fav]');
        if (!coeur) { MH.bandeau('Les favoris ne sont pas disponibles ici.'); return; }
        coeur.click();
    }
    function ouvrirListes(ctx) {
        const b = ctx.carte?.querySelector('.card-list-btn[data-addlist]');
        if (!b) { MH.bandeau('Les listes ne sont pas disponibles ici.'); return; }
        b.click();
    }

    // ── La machine à gestes ─────────────────────────────────
    let g = null;

    function fondDe(carte) {
        let f = carte.querySelector(':scope > .mh-carte-fond');
        if (!f) {
            f = document.createElement('div');
            f.className = 'mh-carte-fond';
            f.setAttribute('aria-hidden', 'true');
            f.innerHTML = '<span></span>';
            carte.insertBefore(f, carte.firstChild);
        }
        return f;
    }

    function nettoyer(carte) {
        carte.classList.remove('mh-carte-glisse', 'mh-carte-retour');
        carte.style.removeProperty('--mh-dx');
        carte.querySelector(':scope > .mh-carte-fond')?.remove();
    }

    function surDebut(e) {
        if (g) return;
        if (e.touches && e.touches.length !== 1) return;
        const carte = e.target.closest ? e.target.closest(CARTES) : null;
        if (!carte) return;
        // Un geste commencé sur un vrai bouton lui appartient.
        if (e.target.closest('button, input, select, textarea')) return;

        const t = e.touches ? e.touches[0] : e;
        g = {
            carte, x0: t.clientX, y0: t.clientY, dx: 0,
            mode: null, arme: false,
            minuteur: setTimeout(() => {
                if (!g || g.mode) return;
                g.mode = 'long';
                // Vibration courte : sur un appui long, rien à l'écran ne
                // change avant que la feuille monte. Sans retour physique,
                // l'utilisateur relâche avant les 500 ms parce qu'il croit
                // que rien ne se passe.
                vibrer('leger');
                menu(contexte(carte));
            }, APPUI_LONG),
        };
    }

    function surBouge(e) {
        if (!g) return;
        const t = e.touches ? e.touches[0] : e;
        const dx = t.clientX - g.x0, dy = t.clientY - g.y0;

        if (g.mode === null) {
            if (Math.abs(dx) > TOLERANCE || Math.abs(dy) > TOLERANCE) clearTimeout(g.minuteur);
            // Le doigt part plus verticalement qu'horizontalement : c'est un
            // défilement. On lâche définitivement — sans ce verrou, un
            // défilement légèrement oblique finirait par armer un balayage.
            if (Math.abs(dy) > Math.abs(dx)) { g.mode = 'abandon'; return; }
            if (Math.abs(dx) < ENGAGEMENT) return;
            g.mode = 'balaye';
            g.carte.classList.add('mh-carte-glisse');
            g.carte.classList.remove('mh-carte-retour');
        }
        if (g.mode !== 'balaye') return;

        g.dx = dx;
        const f = fondDe(g.carte);
        const droite = dx > 0;
        f.classList.toggle('droite', droite);
        f.classList.toggle('gauche', !droite);
        // L'icône du fond dit ce que CE balayage fera, pas ce qu'il
        // faisait quand elle a été écrite en dur.
        const ico = actionGeste(droite ? 'balayageDroite' : 'balayageGauche').ico;
        if (f.dataset.ico !== ico) { f.dataset.ico = ico; f.firstChild.innerHTML = window.MH.icon(ico, 28); }

        // Un geste réglé sur « Rien » ne s'arme pas : sans ça, la carte
        // se colorerait et vibrerait pour n'aboutir à rien du tout.
        const seuil = Math.max(SEUIL_MIN, g.carte.offsetWidth * 0.4);
        g.arme = Math.abs(dx) >= seuil
            && !!actionGeste(droite ? 'balayageDroite' : 'balayageGauche').act;
        f.classList.toggle('arme', g.arme);
        g.carte.style.setProperty('--mh-dx', dx + 'px');
    }

    function surFin() {
        if (!g) return;
        clearTimeout(g.minuteur);
        const { carte, mode, arme, dx } = g;
        const gestePris = mode === 'balaye' || mode === 'long';
        g = null;

        if (mode === 'balaye') {
            // La carte revient TOUJOURS à sa place : elle n'est pas supprimée,
            // et la laisser décalée le temps d'une requête donnerait à croire
            // qu'elle va disparaître.
            carte.classList.add('mh-carte-retour');
            carte.style.setProperty('--mh-dx', '0px');
            setTimeout(() => nettoyer(carte), 260);

            if (arme) {
                // « succès » et non « léger » : ce n'est plus l'accusé de
                // réception d'un appui, c'est la confirmation qu'une action est
                // PARTIE. Les deux se ressemblaient, et on ne savait pas au
                // doigt si le balayage avait pris.
                vibrer('succes');
                const a = actionGeste(dx > 0 ? 'balayageDroite' : 'balayageGauche');
                if (a.act) a.act(contexte(carte));
            }
        }

        // Le `click` de fin de geste ouvrirait la série : sur un appui long
        // comme sur un balayage, c'est exactement ce qu'on ne veut pas.
        if (gestePris) {
            const bloquer = (ev) => {
                // Sauf DANS la surcouche que ce geste vient d'ouvrir.
                //
                // Sans cette exception, le garde avalait aussi les touchers du
                // menu : appui long, la feuille monte, on lève le doigt, on
                // tape « Marquer lu » — et rien ne se passe, parce qu'on est
                // encore dans les 400 ms. Mesuré : clic à 50 ms bloqué et
                // action jamais partie ; à 1200 ms, tout marche. Une fenêtre
                // morte que l'utilisateur ne peut ni voir ni comprendre, et
                // qu'il attribue à l'application qui « rate » ses touchers.
                if (ev.target.closest && ev.target.closest('.mh-feuille, .mh-feuille-fond, .mh-bandeau')) return;
                ev.preventDefault();
                ev.stopPropagation();
            };
            document.addEventListener('click', bloquer, true);
            setTimeout(() => document.removeEventListener('click', bloquer, true), 400);
        }
    }

    // Posé AVANT la branche du bureau, qui s'arrête plus bas : l'aperçu
    // rapide (DEC-07) lit `contexte` au pointeur fin aussi.
    window.MH = window.MH || {};
    window.MH.cartesGestes = { marquerSerieLue, telechargerProchain, menu, contexte };

    styles();
    if (!TACTILE) {
        // DS-05 : au clavier aussi — Maj+F10 ou la touche Menu sur une carte
        // qui a le focus. Chromium n'émet pas toujours `contextmenu` pour ces
        // touches hors d'un champ ; on les lit donc directement.
        let ouvertAuClavier = 0;
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
            const carte = /** @type {Element} */ (e.target).closest?.(CARTES);
            if (!carte) return;
            e.preventDefault();
            ouvertAuClavier = Date.now();
            const r = carte.getBoundingClientRect();
            menu(contexte(carte), { x: r.left + 24, y: Math.max(8, r.top + 24) });
        });
        document.addEventListener('contextmenu', (e) => {
            const carte = e.target.closest?.(CARTES);
            if (!carte || e.shiftKey) return;
            e.preventDefault();
            if (Date.now() - ouvertAuClavier < 500) return;   // déjà ouvert par la touche
            menu(contexte(carte), { x: e.clientX, y: e.clientY });
        });
        return;
    }
    document.addEventListener('touchstart', surDebut, { passive: true });
    document.addEventListener('touchmove', surBouge, { passive: true });
    document.addEventListener('touchend', surFin, { passive: true });
    document.addEventListener('touchcancel', surFin, { passive: true });
})();
