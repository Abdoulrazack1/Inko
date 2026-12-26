// lecture-recherche.js — chercher un mot dans le chapitre d'un roman
window.MHRoman = window.MHRoman || {};
window.MHRoman.recherche = function (L) {
    'use strict';
    const MH = window.MH;

    // ── Chercher DANS le chapitre (F) ───────────────────────
    //
    // Un chapitre de web novel fait couramment dix mille mots, et l'application
    // n'offrait aucun moyen d'y retrouver quoi que ce soit : ni le nom d'un
    // personnage croisé trois pages plus tôt, ni l'endroit où on s'était
    // arrêté. Le `Ctrl+F` du navigateur ne comble pas ce trou — en mode pages,
    // le texte est disposé en colonnes dont la plupart sont hors de l'écran, et
    // le navigateur les « trouve » sans jamais pouvoir les amener sous les yeux.
    //
    // ── Comment le surlignage est posé ──────────────────────
    //
    // On parcourt les NŒUDS DE TEXTE et on enveloppe les correspondances, au
    // lieu de réécrire `innerHTML`. Réécrire le HTML détruirait la sélection en
    // cours, les ancres du sommaire et les repères de la synthèse vocale — trois
    // choses que ce lecteur pose sur le texte et qui n'ont aucune raison de
    // tomber parce qu'on cherche un mot.
    //
    // La comparaison ignore la casse ET les accents, sans quoi « evenement » ne
    // trouverait pas « événement » (`plier`, partagé avec surlignages.js).
    const plier = (t) => window.MHSurlignages.plier(t);

    let rechercheOuverte = false;
    let rechercheHits = [];
    let rechercheIdx = -1;

    function retirerSurlignage() {
        const zone = document.getElementById('novelContent');
        if (!zone) return;
        zone.querySelectorAll('mark.nf-hit').forEach((m) => {
            const t = document.createTextNode(m.textContent);
            m.parentNode.replaceChild(t, m);
        });
        // `normalize()` recolle les nœuds de texte scindés par le surlignage.
        // Sans lui, chaque recherche fragmente un peu plus le chapitre, et la
        // suivante ne retrouve plus un terme à cheval sur deux morceaux.
        zone.normalize();
        rechercheHits = [];
        rechercheIdx = -1;
        L.redessiner();   // FEA-14 : les nœuds ont changé
    }

    function surligner(terme) {
        retirerSurlignage();
        const zone = document.getElementById('novelContent');
        if (!zone || !terme || terme.length < 2) { majCompteurRecherche(); return; }
        const cible = plier(terme);

        // On collecte AVANT de modifier : remplacer un nœud pendant qu'on
        // parcourt l'arbre invaliderait le parcours.
        const noeuds = [];
        const it = document.createTreeWalker(zone, NodeFilter.SHOW_TEXT, {
            acceptNode(n) {
                if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
                const p = n.parentElement;
                if (!p || p.closest('script, style, mark.nf-hit')) return NodeFilter.FILTER_REJECT;
                return NodeFilter.FILTER_ACCEPT;
            },
        });
        let n;
        while ((n = it.nextNode())) noeuds.push(n);

        for (const noeud of noeuds) {
            const brut = noeud.nodeValue;
            const plie = plier(brut);
            let depuis = 0;
            const morceaux = [];
            for (;;) {
                const i = plie.indexOf(cible, depuis);
                if (i < 0) break;
                morceaux.push([i, i + cible.length]);
                depuis = i + cible.length;
            }
            if (!morceaux.length) continue;

            const frag = document.createDocumentFragment();
            let curseur = 0;
            for (const [a, b] of morceaux) {
                if (a > curseur) frag.appendChild(document.createTextNode(brut.slice(curseur, a)));
                const mark = document.createElement('mark');
                mark.className = 'nf-hit';
                mark.textContent = brut.slice(a, b);
                frag.appendChild(mark);
                rechercheHits.push(mark);
                curseur = b;
            }
            if (curseur < brut.length) frag.appendChild(document.createTextNode(brut.slice(curseur)));
            noeud.parentNode.replaceChild(frag, noeud);
        }
        L.redessiner();   // FEA-14 : les nœuds ont changé

        if (rechercheHits.length) allerAuHit(0);
        majCompteurRecherche();
    }

    function allerAuHit(i) {
        if (!rechercheHits.length) return;
        rechercheHits[rechercheIdx]?.classList.remove('on');
        rechercheIdx = (i + rechercheHits.length) % rechercheHits.length;
        const m = rechercheHits[rechercheIdx];
        m.classList.add('on');
        // `scrollIntoView` opère aussi sur l'axe horizontal : c'est ce qui rend
        // le mode pages navigable, là où le Ctrl+F du navigateur échoue.
        m.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
        majCompteurRecherche();
    }

    function majCompteurRecherche() {
        const c = document.getElementById('nfCompteur');
        if (!c) return;
        const champ = document.getElementById('nfChamp');
        const terme = (champ?.value || '').trim();
        if (terme.length < 2) { c.textContent = ''; return; }
        c.textContent = rechercheHits.length
            ? `${rechercheIdx + 1} / ${rechercheHits.length}`
            : 'aucun résultat';
        // `aria-live` sur la barre : sans annonce, un lecteur d'écran ne saurait
        // pas si la frappe a produit quelque chose.
        c.setAttribute('aria-live', 'polite');
    }

    function ouvrirRecherche() {
        if (rechercheOuverte) { document.getElementById('nfChamp')?.focus(); return; }
        const hote = document.getElementById('novelWrap') || document.body;
        const barre = document.createElement('div');
        barre.className = 'novel-find';
        barre.id = 'novelFind';
        barre.setAttribute('role', 'search');
        barre.innerHTML = `
            <input type="search" id="nfChamp" class="nf-champ" placeholder="Chercher dans le chapitre…"
                   aria-label="Chercher dans le chapitre" autocomplete="off" spellcheck="false">
            <span class="nf-compteur" id="nfCompteur"></span>
            <button type="button" class="nf-btn" id="nfPrec" aria-label="Occurrence précédente" title="Précédent (Maj+Entrée)">${MH.icon('gauche', 16)}</button>
            <button type="button" class="nf-btn" id="nfSuiv" aria-label="Occurrence suivante" title="Suivant (Entrée)">${MH.icon('droite', 16)}</button>
            <button type="button" class="nf-btn" id="nfFermer" aria-label="Fermer la recherche" title="Fermer (Échap)">${MH.icon('fermer', 16)}</button>`;
        hote.appendChild(barre);
        rechercheOuverte = true;
        // Elle n'existe que dans le DOM : sans entree d'historique, le bouton
        // retour d'Android quitterait le chapitre en la laissant ouverte.
        fermerBarre = window.MH?.surcouche ? MH.surcouche(fermerReel) : fermerReel;

        const champ = barre.querySelector('#nfChamp');
        let minuteur = null;
        champ.addEventListener('input', () => {
            // Débounce : surligner à chaque frappe sur un chapitre de dix mille
            // mots rendrait la saisie hachée.
            clearTimeout(minuteur);
            minuteur = setTimeout(() => surligner(champ.value.trim()), 220);
        });
        champ.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); allerAuHit(rechercheIdx + (e.shiftKey ? -1 : 1)); }
            else if (e.key === 'Escape') { e.preventDefault(); fermerRecherche(); }
        });
        barre.querySelector('#nfSuiv').addEventListener('click', () => allerAuHit(rechercheIdx + 1));
        barre.querySelector('#nfPrec').addEventListener('click', () => allerAuHit(rechercheIdx - 1));
        barre.querySelector('#nfFermer').addEventListener('click', fermerRecherche);
        champ.focus();
    }

    let fermerBarre = () => {};
    function fermerReel() {
        retirerSurlignage();
        document.getElementById('novelFind')?.remove();
        rechercheOuverte = false;
    }
    function fermerRecherche() { fermerBarre(); fermerReel(); }

    function basculerRecherche() {
        if (rechercheOuverte) fermerRecherche(); else ouvrirRecherche();
    }

    return { basculerRecherche, fermerRecherche };
};
