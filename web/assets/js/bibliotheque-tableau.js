// bibliotheque-tableau.js — deux vues de plus : tableau et étagère (BIB-19)
// ------------------------------------------------------------
// Le tableau met une série par ligne, avec les colonnes qu'on choisit ; un
// titre de colonne trie, un second clic inverse. L'étagère range les séries
// par leur dos, comme de vrais livres. Dans les deux, une série reste une
// `.lib2-card` : sélection, panneau de détail, clic droit et clavier suivent.
(function () {
    'use strict';
    if (window.MHTableau) return;
    const MH = window.MH;
    const VUES = ['grid', 'list', 'table', 'dos'];
    const PREF = 'libColonnes';

    // `tri` : la valeur du sélecteur de tri que l'en-tête commande.
    const COLONNES = {
        statut: { nom: 'Statut', largeur: 'minmax(96px, 1fr)', tri: 'status' },
        progression: { nom: 'Progression', largeur: 'minmax(120px, 1.4fr)', tri: 'progress' },
        nonlus: { nom: 'À lire', largeur: '72px', tri: 'unread' },
        lecture: { nom: 'Dernière lecture', largeur: 'minmax(110px, 1fr)', tri: 'recent-read' },
        source: { nom: 'Source', largeur: 'minmax(100px, 1fr)', tri: 'source' },
        categorie: { nom: 'Catégorie', largeur: 'minmax(96px, 1fr)' },
        ajout: { nom: 'Ajoutée le', largeur: 'minmax(96px, 1fr)', tri: 'recent' },
        rythme: { nom: 'Rythme', largeur: 'minmax(110px, 1fr)', tri: 'rythme' },
    };
    const DEFAUT = ['statut', 'progression', 'nonlus', 'lecture', 'source'];

    function valider(v) {
        try { v = typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { v = null; }
        return Array.isArray(v) ? Object.keys(COLONNES).filter((c) => v.includes(c)) : DEFAUT.slice();
    }
    const colonnes = () => valider(window.Storage?.getPref?.(PREF));

    /** Les largeurs, posées une fois sur la grille : toutes les lignes s'alignent dessus. */
    const gabarit = () => ['minmax(180px, 3fr)', ...colonnes().map((c) => COLONNES[c].largeur), '40px'].join(' ');

    function cellule(c, d) {
        if (c === 'statut') return d.statut ? MH.html`<span class="lib2-statut" style="--statut:${d.teinteStatut}">${d.statut}</span>` : '—';
        if (c === 'progression') return d.lus
            ? MH.html`<span class="lt-jauge" aria-hidden="true"><i style="--part:${d.pct}%"></i></span><span class="lt-num">${d.lus} / ${d.total}</span>` : d.total ? `0 / ${d.total}` : '—';
        if (c === 'nonlus') return d.nonLus ? MH.html`<b class="lib2-nonlus">${d.nonLus}</b>` : MH.html`<span class="lt-ajour" title="À jour">${MH.brut(MH.icon('check', 16))}</span>`;
        if (c === 'lecture') return d.lecture ? MH.date(d.lecture, 'courte') : '—';
        if (c === 'ajout') return d.ajout ? MH.date(d.ajout, 'courte') : '—';
        return d[c] || '—';
    }

    /** `d` : ce que bibliotheque.js sait déjà de la série. */
    function rangee(d) {
        return MH.html`<a class="lib2-card lt-rangee${d.classes}" href="${d.href}" data-manga-id="${d.id}" data-src="${d.src}">
            <span class="lt-titre"><span class="lib2-cover"><img src="${MH.brut(d.cover)}" alt="" loading="lazy" decoding="async">${d.choix === null ? '' : MH.html`<span class="lib2-check${d.choix ? ' on' : ''}"></span>`}</span><span class="lib2-title">${d.titre}</span></span>
            ${colonnes().map((c) => MH.html`<span class="lt-cel" data-col="${c}">${cellule(c, d)}</span>`)}
            <button type="button" class="lib2-pin${d.epingle ? ' on' : ''}" data-pin="${d.id}" data-src="${d.src}" title="${d.epingle ? 'Désépingler' : 'Épingler en haut'}" aria-label="Épingler">${MH.brut(MH.icon('pin', 15))}</button>
        </a>`.toString();
    }

    // Une teinte par série, toujours la même : on retrouve un livre à sa couleur.
    function teinte(id) {
        let h = 2166136261;
        for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
        return ((h >>> 8) * 137) % 360;
    }
    // Plus la série est longue, plus le livre est épais ; au doigt, jamais moins de 44 px.
    const auDoigt = window.matchMedia?.('(hover: none)').matches;
    const epaisseurDe = (total) => Math.max(auDoigt ? 44 : 0, Math.round(34 + Math.min(30, Math.sqrt(total || 0) * 1.8)));
    function dos(d) {
        const epaisseur = epaisseurDe(d.total);
        const haut = 86 + (teinte(d.id + 'h') % 15);   // des livres de tailles un peu différentes
        const etat = d.nonLus ? `${d.nonLus} à lire` : d.lus ? 'à jour' : 'pas commencé';
        return MH.html`<a class="lib2-card lt-dos${d.classes}" href="${d.href}" data-manga-id="${d.id}" data-src="${d.src}" style="--teinte:${teinte(d.id)};--epaisseur:${epaisseur}px;--taille:${haut / 100}" title="${d.titre} · ${etat}" aria-label="${d.titre}, ${etat}">
            ${d.choix === null ? '' : MH.html`<span class="lib2-check${d.choix ? ' on' : ''}"></span>`}
            <span class="lt-dos-titre">${d.titre}</span>${d.nonLus ? MH.html`<span class="lt-dos-n">${d.nonLus > 99 ? '99+' : d.nonLus}</span>` : ''}</a>`.toString();
    }

    function entete(tri, inverse) {
        const tete = (nom, v) => (v
            ? MH.html`<button type="button" class="lt-tri${v === tri ? ' on' : ''}" data-tri="${v}" aria-label="${`Trier par : ${nom}`}${v === tri ? (inverse ? ', ordre inversé' : ', tri en cours') : ''}">${nom}${v === tri ? MH.html`<i class="${inverse ? 'lt-inverse' : ''}" aria-hidden="true">${MH.brut(MH.icon('chevron', 13))}</i>` : ''}</button>`
            : MH.html`<span>${nom}</span>`);
        return MH.html`<div class="lt-tete" role="group" aria-label="Colonnes">${tete('Titre', 'title')}${colonnes().map((c) => MH.html`<span class="lt-cel" data-col="${c}">${tete(COLONNES[c].nom, COLONNES[c].tri)}</span>`)}
            <button type="button" class="lt-colonnes" title="Choisir les colonnes" aria-label="Choisir les colonnes">${MH.brut(MH.icon('gear', 15))}</button></div>`.toString();
    }

    function choisirColonnes(apres) {
        const corps = document.createElement('div');
        const choix = new Set(colonnes());
        corps.innerHTML = MH.html`<ul class="lt-choix">${Object.entries(COLONNES).map(([id, c]) => MH.html`<li><label><input type="checkbox" value="${id}" ${choix.has(id) ? 'checked' : ''}><span>${c.nom}</span></label></li>`)}</ul>`;
        corps.addEventListener('change', (e) => {
            if (e.target.checked) choix.add(e.target.value); else choix.delete(e.target.value);
            const s = JSON.stringify([...choix]);
            window.Storage?.setPref?.(PREF, s);
            if (window.API?.isLoggedIn?.()) window.API.me.saveSettings({ [PREF]: s }).catch(() => { /* l'appareil les garde */ });
            apres();
        });
        MH.feuille({ titre: 'Colonnes du tableau', contenu: corps, actions: [{ libelle: 'Terminé', principal: true, onClick: (f) => f.fermer() }] });
    }

    window.MHTableau = { VUES, COLONNES, valider, colonnes, gabarit, rangee, dos, epaisseur: epaisseurDe, entete, choisirColonnes, teinte };
})();
