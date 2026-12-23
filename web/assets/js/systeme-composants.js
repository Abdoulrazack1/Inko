// ============================================================
// systeme-composants.js — chaque composant, dans tous ses états (DS-12)
// ------------------------------------------------------------
// Un registre : un composant, une phrase qui dit quand l'employer, et ses
// états en balisage RÉEL — les classes des feuilles communes, jamais une
// imitation. Un test vérifie que chaque classe montrée ici existe et sert
// ailleurs dans l'application, et des captures gardent leur dessin.
//
// Un état est soit du balisage, soit une fonction qui monte le composant
// (états vides, squelettes), soit un geste (`essai`) dont le code affiché
// est celui qui tourne.
// ============================================================
(function () {
    'use strict';
    const zone = document.getElementById('syListe');
    if (!zone) return;

    const ico = (n, t = 18) => MH.brut(MH.icon(n, t));
    // Des couvertures dessinées pour cette page : elle n'a besoin d'aucune source.
    const couv = (nom) => `/assets/img/exemples/${nom}.svg`;
    /** Celle qu'Inko pose quand la source n'en donne pas. */
    const sansCouv = MH.placeholderCover('exemple');

    const carte = (titre, image, faits, { adulte = false, gardee = false } = {}) => MH.html`<div class="manga-card">
    <a href="#carte" class="manga-card-link" aria-label="${titre}"${MH.brut(adulte ? ' data-nsfw="1"' : '')}></a>
    <div class="manga-card-cover"><img src="${image}" alt=""></div>
    <div class="manga-card-info">
        <div class="manga-card-title">${titre}</div>${gardee ? MH.html`
        <button type="button" class="card-fav-btn is-fav" aria-pressed="true" title="Retirer des favoris" aria-label="Retirer des favoris">${MH.brut(MH.heartIcon(true))}</button>` : ''}
        <div class="manga-card-meta">${faits.map(([classe, texte]) => MH.html`<span class="${classe}">${texte}</span>`)}</div>
    </div>
</div>`;

    const COMPOSANTS = [
        {
            id: 'boutons', nom: 'Bouton',
            quand: 'Quatre degrés, du plus fort au plus discret. Un seul bouton plein par écran.',
            etats: [
                ['Plein', MH.html`<button type="button" class="btn btn-primary">Continuer</button>`],
                ['Neutre', MH.html`<button type="button" class="btn btn-secondary">Comparer</button>`],
                ['Discret', MH.html`<button type="button" class="btn btn-ghost">Plus tard</button>`],
                ['Danger', MH.html`<button type="button" class="btn btn-danger">Supprimer</button>`],
                ['Avec une icône', MH.html`<button type="button" class="btn btn-secondary">${[ico('download'), 'Télécharger']}</button>`],
                ['Icône seule', MH.html`<button type="button" class="btn btn-ghost btn-icon" aria-label="Partager">${ico('lien')}</button>`],
                ['Petit', MH.html`<button type="button" class="btn btn-secondary btn-sm">Réessayer</button>`],
                ['Indisponible', MH.html`<button type="button" class="btn btn-primary" disabled>Envoyer</button>`],
            ],
        },
        {
            id: 'puces', nom: 'Puce',
            quand: 'Elle filtre ou elle choisit. Allumée, elle prend l’encre et garde l’orange pour les boutons.',
            etats: [
                ['Éteinte', MH.html`<button type="button" class="puce" aria-pressed="false">Terminées</button>`],
                ['Allumée', MH.html`<button type="button" class="puce" aria-pressed="true">En cours</button>`],
                ['Avec un compte', MH.html`<button type="button" class="puce" aria-pressed="false">À lire <small>12</small></button>`],
                ['Avec une icône', MH.html`<button type="button" class="puce" aria-pressed="false">${[ico('download', 16), 'Hors ligne']}</button>`],
            ],
        },
        {
            id: 'onglets', nom: 'Onglets',
            quand: 'Plusieurs vues d’une même page. Les flèches du clavier passent de l’une à l’autre.',
            etats: [
                ['Trois vues', MH.html`<div class="onglets" role="tablist" aria-label="Exemple d’onglets">
    <button type="button" role="tab" aria-selected="true">Populaires</button>
    <button type="button" role="tab" aria-selected="false" tabindex="-1">Récents</button>
    <button type="button" role="tab" aria-selected="false" tabindex="-1">Non lus <span>4</span></button>
</div>`, 'large'],
            ],
        },
        {
            id: 'bascules', nom: 'Bascule',
            quand: 'Un réglage qui s’applique tout de suite, sans bouton pour valider.',
            etats: [
                ['Éteinte', MH.html`<input type="checkbox" class="bascule" aria-label="Alertes">`],
                ['Allumée', MH.html`<input type="checkbox" class="bascule" aria-label="Alertes activées" checked>`],
                ['Indisponible', MH.html`<input type="checkbox" class="bascule" aria-label="Alertes indisponibles" disabled>`],
            ],
        },
        {
            id: 'champs', nom: 'Champ', forme: 'lignes',
            quand: 'Un refus se dit sous le champ, avec ce qu’il faut corriger.',
            etats: [
                ['Vide', MH.html`<input type="text" class="champ" placeholder="Nom de la liste" aria-label="Nom de la liste">`],
                ['Rempli', MH.html`<input type="text" class="champ" value="À lire ce soir" aria-label="Nom rempli">`],
                ['Refusé', MH.html`<div>
    <input type="text" class="champ" value="À lire" aria-label="Nom refusé" aria-invalid="true" aria-describedby="nomErreur">
    <span class="champ-erreur" id="nomErreur">Tu as déjà une liste de ce nom.</span>
</div>`],
                ['Indisponible', MH.html`<input type="text" class="champ" value="Favoris" aria-label="Nom fixe" disabled>`],
                ['Choix', MH.html`<select class="champ" aria-label="Trier">
    <option>Les plus récentes</option>
    <option>Titre</option>
</select>`],
                ['Texte long', MH.html`<textarea class="champ" rows="3" aria-label="Note">Le tome 3 change tout.</textarea>`],
            ],
        },
        {
            id: 'carte', nom: 'Carte de série', forme: 'cartes',
            quand: 'La même carte partout où une œuvre se montre. Toute sa surface ouvre la fiche.',
            etats: [
                ['Complète', carte('Le phare de minuit', couv('barque'), [['mc-qui', 'Aya Mori'], ['mc-year', '2024']])],
                ['Dans ta bibliothèque', carte('Les toits de Kyoto', couv('fenetre'), [['mc-qui', 'Ren Sato']], { gardee: true })],
                ['Terminée', carte('La neige du Nord', couv('montagne'), [['mc-qui', 'Aya Mori'], ['mc-status mc-completed', 'Terminé']])],
                ['Pour adultes', carte('Une nuit de trop', couv('orchidee'), [['mc-qui', 'Ren Sato']], { adulte: true })],
                ['Sans couverture', carte('Carnet perdu', sansCouv, [['mc-qui', 'Autrice inconnue']])],
                ['En attente', (el) => MH.squelette(el, { n: 1, type: 'carte' }), { code: "MH.squelette(zone, { n: 12, type: 'carte' })" }],
            ],
        },
        {
            id: 'portes', nom: 'Porte',
            quand: 'Un chemin vers une autre page : ce que c’est, et ce qu’on y trouve.',
            etats: [
                ['Deux lignes', MH.html`<a class="chemin" href="catalogue.html">
    <span class="chemin-ico" aria-hidden="true">${ico('catalogue', 22)}</span>
    <span class="chemin-texte"><b>Parcourir le catalogue</b><small>Tout ce que proposent tes sources</small></span>
</a>`, 'large'],
                ['Une ligne', MH.html`<a class="chemin" href="recherche.html">
    <span class="chemin-ico" aria-hidden="true">${ico('search', 22)}</span>
    <span class="chemin-texte"><b>Chercher une série</b></span>
</a>`, 'large'],
            ],
        },
        {
            id: 'affiche', nom: 'Affiche',
            quand: 'La tête d’une page qui parle d’une œuvre ou d’un auteur. Sa couleur vient de la couverture.',
            etats: [
                ['Avec un éventail', (el) => {
                    el.innerHTML = MH.html`<div class="affiche sy-affiche">
    <div class="sy-affiche-texte"><b>Aya Mori</b><p>Cinq œuvres sur deux sources.</p><button type="button" class="btn btn-ghost">Voir ses œuvres</button></div>
    <div class="eventail" aria-hidden="true"></div>
</div>`;
                    MH.eventail(el.querySelector('.affiche'), ['sabre', 'montagne', 'barque', 'fenetre', 'orchidee'].map((nom) => ({ id: nom, cover: couv(nom) })));
                }, { large: true, code: 'MH.eventail(bloc, series)' }],
            ],
        },
        {
            id: 'signes', nom: 'Signe',
            quand: 'Un mot japonais au pinceau et une teinte, pour reconnaître un genre ou un sujet d’un coup d’œil.',
            etats: ['Aventure', 'Romance', 'Horreur', 'Science-fiction', 'Comédie', 'Mystère'].map((g) => [g, (el) => {
                el.innerHTML = MH.html`<a class="signe-genre sy-signe" href="${'genre.html?nom=' + encodeURIComponent(g)}">${g}</a>`;
                window.MHGenres.poser(el.firstElementChild, g);
            }]),
        },
        {
            id: 'jauges', nom: 'Jauge', forme: 'lignes',
            quand: 'Trois épaisseurs : sous une couverture, dans une liste, pour un objectif.',
            etats: [['Mince', '--jauge-fine', 28], ['Normale', '--jauge-normale', 54], ['Épaisse', '--jauge-epaisse', 82]].map(([nom, jeton, part]) =>
                [nom, MH.html`<div class="jauge" style="--jauge-epaisseur:var(${jeton})" role="progressbar" aria-label="${nom}" aria-valuenow="${part}" aria-valuemin="0" aria-valuemax="100"><div style="--part:${part}%"></div></div>`]),
        },
        {
            id: 'attentes', nom: 'Attente', forme: 'lignes',
            quand: 'La forme de ce qui arrive, à sa vraie taille : rien ne saute quand le contenu se pose.',
            etats: [
                ['Lignes', (el) => MH.squelette(el, { n: 3, type: 'ligne' }), { code: "MH.squelette(zone, { n: 3, type: 'ligne' })" }],
                ['Rangs', (el) => MH.squelette(el, { n: 4, type: 'rang' }), { code: "MH.squelette(zone, { n: 4, type: 'rang' })" }],
                ['Phrase', MH.html`<p class="mh-attente" role="status">Chargement de tes listes…</p>`],
            ],
        },
        {
            id: 'vides', nom: 'État vide et erreur',
            quand: 'Ce qui se passe, et quoi faire maintenant. Une erreur propose toujours de réessayer.',
            etats: [
                ['Rien à montrer', (el) => MH.poserEtatVide(el, { signe: ['書', 65], niveau: 4, titre: 'Ta bibliothèque est vide', texte: 'Ajoute une série depuis sa fiche.', actions: [{ libelle: 'Parcourir le catalogue', href: 'catalogue.html' }] }),
                    { large: true, code: "MH.poserEtatVide(zone, { signe, titre, texte, actions })" }],
                ['Une erreur', (el) => MH.poserEtatErreur(el, new Error('ECONNREFUSED'), { niveau: 4, onRetry: () => MH.toast('Nouvel essai') }),
                    { large: true, code: 'MH.poserEtatErreur(zone, erreur, { onRetry })' }],
            ],
        },
        {
            id: 'messages', nom: 'Message',
            quand: 'Bref s’il confirme, avec un bouton s’il propose, et il reste tant qu’on peut annuler.',
            etats: [
                ['Confirmation', { essai: () => MH.toast('Ajoutée à ta bibliothèque') }],
                ['Avec un geste', { essai: () => MH.bandeau('Une nouvelle version est prête', { action: 'Recharger' }) }],
                ['Annulable', { essai: () => MH.annuler('Série retirée', { surAnnulation: async () => {} }) }],
            ],
        },
        {
            id: 'fenetres', nom: 'Fenêtre',
            quand: 'Pour une question ou un choix. Échap la ferme, et le clavier revient d’où il venait.',
            etats: [
                ['Question', { essai: () => MH.confirm('Tes signets seront gardés.', { title: 'Retirer cette série ?', okText: 'Retirer', danger: true }) }],
                ['Saisie', { essai: () => MH.prompt('Nom de la liste', { title: 'Nouvelle liste', okText: 'Créer' }) }],
                ['Feuille', { essai: () => MH.feuille({ titre: 'Trier', hauteur: 'rapide', contenu: 'Sur téléphone, elle monte du bas de l’écran.', actions: [{ libelle: 'Appliquer', principal: true }] }) }],
                ['Menu', { essai: () => montrerMenu() }, { code: 'MH.menuContexte({ titre, x, y, declencheur, entrees })' }],
            ],
        },
        {
            id: 'icones', nom: 'Icône', forme: 'icones',
            quand: 'Un seul trait, la couleur du texte autour. Toujours avec un nom, écrit ou lu.',
            etats: MH.nomsIcones().sort().map((n) => [n, ico(n, 22), { code: `MH.icon('${n}')`, brut: true }]),
        },
    ];

    async function montrerMenu() {
        const b = /** @type {HTMLElement} */ (document.activeElement);
        if (!MH.menuContexte) await MH.charger('assets/js/menu-contexte.js');
        const r = b.getBoundingClientRect();
        MH.menuContexte({
            titre: 'Le phare de minuit', x: r.left, y: r.bottom + 8, declencheur: b,
            entrees: [
                { ico: 'book', libelle: 'Continuer la lecture', act: () => {} },
                { ico: 'bookmark', libelle: 'Épinglée', coche: 'true', act: () => {} },
                null,
                { ico: 'corbeille', libelle: 'Retirer', danger: true, act: () => {} },
            ],
        });
    }

    // ── Le code d'un état : ce qu'on collerait dans une page ──
    const net = (html) => String(html).replace(/src="data:[^"]*"/g, 'src="…"').replace(/<svg class="mh-icon"[\s\S]*?<\/svg>/g, '<svg …></svg>').trim();
    function code(quoi, o) {
        if (o.code) return o.code;
        if (quoi.essai) return String(quoi.essai).replace(/^\(\)\s*=>\s*/, '');
        return typeof quoi === 'function' ? '' : net(quoi);
    }
    async function copier(texte, dit = 'Code copié') {
        try { await navigator.clipboard.writeText(texte); MH.toast(dit); } catch (e) { MH.toast('La copie est bloquée par le navigateur'); }
    }

    // ── Rendu ────────────────────────────────────────────────
    const codes = new Map();
    function etat(c, [nom, quoi, extra], i) {
        const o = typeof extra === 'string' ? { large: extra === 'large' } : extra || {};
        const cle = `${c.id}-${i}`;
        codes.set(cle, code(quoi, o));
        const legende = codes.get(cle)
            ? MH.html`<button type="button" class="sy-copier" data-code="${cle}" title="Copier le code">${nom}${ico('copy', 14)}</button>` : nom;
        const scene = quoi.essai ? MH.html`<button type="button" class="btn btn-secondary" aria-label="${`Essayer : ${nom}`}">Essayer</button>`
            : typeof quoi === 'function' ? '' : quoi;
        return MH.html`<figure class="${o.large ? 'sy-etat sy-etat--large' : 'sy-etat'}" ${o.brut ? 'data-no-i18n' : ''}>
            <div class="sy-scene" id="${'sc-' + cle}">${scene}</div><figcaption>${legende}</figcaption></figure>`;
    }
    zone.innerHTML = MH.html`${COMPOSANTS.map((c) => MH.html`<section class="sy-comp" id="${c.id}" aria-labelledby="${'t-' + c.id}">
        <h2 id="${'t-' + c.id}">${c.nom}</h2><p class="sy-quoi">${c.quand}</p>
        <div class="${`sy-planche sy-planche--${c.forme || 'libre'}`}">${c.etats.map((e, i) => etat(c, e, i))}</div>
    </section>`)}`;
    for (const c of COMPOSANTS) {
        c.etats.forEach(([, quoi], i) => {
            const scene = document.getElementById(`sc-${c.id}-${i}`);
            if (typeof quoi === 'function') quoi(scene);
            else if (quoi.essai) scene.querySelector('button').addEventListener('click', () => quoi.essai());
        });
    }
    document.getElementById('sySommaire').innerHTML = MH.html`${COMPOSANTS.map((c) => MH.html`<a href="${'#' + c.id}">${c.nom}</a>`)}`;

    zone.addEventListener('click', (e) => {
        const cible = /** @type {Element} */ (e.target);
        const b = /** @type {HTMLElement} */ (cible.closest('[data-code]'));
        if (b) copier(codes.get(b.dataset.code) || '');
        // Une carte de démonstration n'a pas de fiche à ouvrir.
        if (cible.closest('a[href="#carte"]')) e.preventDefault();
        // Les onglets de l'exemple répondent, comme les vrais.
        const o = cible.closest('.sy-scene [role="tab"]');
        if (o) o.parentElement.querySelectorAll('[role="tab"]').forEach((t) => choisi(t, t === o));
        const p = cible.closest('.sy-scene .puce');
        if (p) p.setAttribute('aria-pressed', String(p.getAttribute('aria-pressed') !== 'true'));
    });
    const choisi = (t, oui) => { t.setAttribute('aria-selected', String(oui)); /** @type {HTMLElement} */ (t).tabIndex = oui ? 0 : -1; };

    // Le sommaire dit où l'on est.
    const liens = [...document.querySelectorAll('#sySommaire a')];
    const vus = new Set();
    const situer = (id) => liens.forEach((a) => (a.getAttribute('href') === '#' + id ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
    situer(COMPOSANTS.some((c) => '#' + c.id === location.hash) ? location.hash.slice(1) : COMPOSANTS[0].id);
    const veille = new IntersectionObserver((l) => {
        l.forEach((x) => (x.isIntersecting ? vus.add(x.target.id) : vus.delete(x.target.id)));
        const ici = COMPOSANTS.find((c) => vus.has(c.id));
        if (ici) situer(ici.id);
    }, { rootMargin: '-20% 0px -55% 0px' });
    zone.querySelectorAll('.sy-comp').forEach((s) => veille.observe(s));

    window.MHComposants = { compte: COMPOSANTS.length, icones: MH.nomsIcones().length, copier };
})();
