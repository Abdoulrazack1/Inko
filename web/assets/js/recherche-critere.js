// recherche-critere.js — choisir ce qu'on tape : un titre, un auteur, un ISBN ou une catégorie
//
// Les calculs sont dans recherche-champs.js, que le hub partage. Ici : les
// boutons sous le champ, l'adresse, et ce que la page dit de chaque critère.
(function () {
    'use strict';
    const C = window.MHChamps;
    const CHOIX = [['', 'Tout'], ['title', 'Titre'], ['author', 'Auteur'], ['isbn', 'ISBN'], ['subject', 'Catégorie']];
    const INVITES = { author: 'Quel auteur cherches-tu ?', isbn: '978…', subject: 'Policier, poésie, voyage…' };
    const lu = new URLSearchParams(location.search).get('by') || '';
    let choisi = C.CRITERES.includes(lu) ? lu : '', livre = null;

    function installer(relancer) {
        const champ = /** @type {HTMLInputElement} */ (document.getElementById('seInput')), invite = champ.placeholder;
        const zone = document.getElementById('seCritere');
        zone.innerHTML = window.MH.html`${CHOIX.map(([v, nom]) => window.MH.html`<button type="button" class="se-chip" data-by="${v}">${nom}</button>`)}`.toString();
        const peindre = () => {
            // « Par l'histoire » (recherche-sens.js) garde sa propre invite.
            if (!window.MHSens?.actif) champ.placeholder = INVITES[choisi] || invite;
            zone.querySelectorAll('button').forEach((b) => { const on = b.dataset.by === choisi; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
        };
        zone.addEventListener('click', (e) => {
            const b = /** @type {HTMLElement} */ (/** @type {HTMLElement} */ (e.target).closest('[data-by]'));
            if (!b || b.dataset.by === choisi) return;
            choisi = b.dataset.by;
            peindre();
            champ.focus();
            relancer();
        });
        peindre();
    }

    /** Le critère de cette recherche ; un ISBN tapé sans rien choisir se reconnaît tout seul. */
    const pour = (q) => C.critereDe(choisi, q);
    /** Les sources à interroger : une catégorie ne se demande qu'à celles qui savent la chercher, un ISBN incomplet à aucune. */
    const sources = (l, by, q) => (by === 'subject' ? l.filter((s) => (s.searchBy || []).includes('subject')) : by === 'isbn' && !C.isbn(q) ? [] : l);

    /** « 3 œuvre(s) » dit ce qu'on a cherché, et quel livre porte l'ISBN. */
    function bilan(n, q, by) {
        if (by === 'isbn' && livre) return `${n} œuvre(s) pour « ${livre.titre} »${livre.auteurs.length ? `, de ${livre.auteurs.join(', ')}` : ''}`;
        if (by === 'author') return `${n} œuvre(s) de « ${q} »`;
        if (by === 'subject') return `${n} œuvre(s) dans la catégorie « ${q} »`;
        return `${n} œuvre(s) pour « ${q} »`;
    }
    /** Pourquoi rien n'est venu : [titre, phrase], ou null pour le message ordinaire. */
    function rien(q, by, aucuneSource) {
        if (by === 'isbn') {
            if (!C.isbn(q)) return ['Ce n’est pas un ISBN', 'Il compte 10 ou 13 chiffres, au dos du livre. Vérifie qu’il n’en manque pas un.'];
            return livre ? ['Aucune source n’a ce livre', 'Essaie de chercher son auteur.'] : ['ISBN inconnu', 'Open Library ne connaît pas ce numéro. Cherche plutôt le titre du livre.'];
        }
        if (by === 'author') return ['Aucune œuvre de cet auteur', 'Essaie son nom de famille seul. Certaines sources ne disent pas qui a écrit leurs œuvres.'];
        if (by === 'subject') return aucuneSource ? ['Aucune source ne cherche par catégorie', 'Project Gutenberg, Gallica et Internet Archive savent le faire. Tu peux les ajouter depuis la page Sources.'] : ['Rien dans cette catégorie', 'Essaie un mot plus large, ou le même en anglais.'];
        return null;
    }

    window.MHCritere = { installer, pour, sources, bilan, rien, noter: (l) => { if (l) livre = l; }, oublier: () => { livre = null; } };
})();
