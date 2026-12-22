// page.js — ce que l’audit des contrôles exécute DANS la page (aucun accès à Node)
'use strict';

// Libellés dont l'action détruit quelque chose : on ne les actionne jamais.
const DESTRUCTIF = /supprim|efface|vider|réinitialis|reinitialis|déconnex|deconnex|révoqu|revoqu|quitter|retirer|annuler l|purge/i;

/** Signature de l'état de la page : ce qui doit changer si le contrôle agit. */
const SIGNATURE = () => ({
    url: location.href,
    noeuds: document.querySelectorAll('*').length,
    // Une EMPREINTE du texte, pas sa longueur.
    //
    // On comparait `…​.length`. Filtrer le catalogue sur « Shonen » remplace
    // vingt-quatre titres par vingt-quatre autres : le nombre de noeuds ne
    // bouge pas, et la longueur totale varie de quelques caracteres — sous le
    // seuil. Sept filtres qui MARCHENT (verifie a la main dans le navigateur :
    // la liste change bien) etaient donc declares INERTE, en tete de la liste
    // « a corriger ». Un faux negatif d'outil coute plus cher qu'un faux
    // positif : il envoie reparer ce qui n'est pas casse.
    texte: (() => {
        const t = (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 8000);
        let h = 0;
        for (let i = 0; i < t.length; i++) { h = (h * 31 + t.charCodeAt(i)) | 0; }
        return h;
    })(),
    dialogues: document.querySelectorAll('dialog[open],.mh-feuille,.mh-modal,[role=dialog]').length,
    // L'empreinte de TOUTES les classes du document, pas seulement celles du
    // `body`. La bascule grille/liste du catalogue pose `list-view` sur la
    // GRILLE : le body ne bouge pas, le nombre de noeuds non plus, le texte non
    // plus — et un controle qui change toute la mise en page passait pour
    // inerte. Verifie a la main : `results-grid` devient
    // `results-grid list-view`. Tout etat rendu par une classe (onglet actif,
    // panneau ouvert, element selectionne) entre desormais dans la mesure.
    classes: (() => {
        let h = 0;
        const els = document.querySelectorAll('*');
        for (let i = 0; i < els.length; i++) {
            // Le RANG compte : « active » passé d'un bouton à son voisin
            // laissait la même suite de classes, donc la même empreinte. Et
            // une pastille de couleur ne change que `aria-pressed`.
            const c = i + (els[i].getAttribute('class') || '') + (els[i].getAttribute('aria-pressed') || '');
            for (let j = 0; j < c.length; j++) { h = (h * 31 + c.charCodeAt(j)) | 0; }
        }
        return h;
    })(),
    // Deux effets que la comparaison OUBLIAIT, alors qu'ils etaient releves ici.
    //
    // `focus` etait deja dans la signature, et la comparaison ne le lisait pas.
    // Le lien d'evitement « Aller au contenu » deplace le focus vers <main> —
    // c'est TOUT ce qu'il doit faire — sans toucher a l'URL, aux noeuds ni au
    // texte. Il ressortait donc INERTE sur les vingt-trois pages : le premier
    // controle de chaque page, celui que rencontre un lecteur d'ecran, accuse
    // a tort. Verifie dans le navigateur : le focus passe bien de BODY a MAIN.
    focus: document.activeElement
        ? document.activeElement.tagName + '#' + (document.activeElement.id || '')
        : '',
    // Meme famille : « remonter en haut », les ancres, le defilement vers un
    // chapitre. Rien ne bouge dans le DOM, et la page a pourtant reagi.
    defilement: Math.round(window.scrollY),
});

/** Les contrôles actionnables, avec de quoi les retrouver. */
const LISTER = ({ DESTRUCTIF_SRC }) => {
    const DESTRUCTIF = new RegExp(DESTRUCTIF_SRC, 'i');
    const visible = (e) => {
        const r = e.getBoundingClientRect();
        const s = getComputedStyle(e);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden'
            && s.display !== 'none' && parseFloat(s.opacity) > 0.05;
    };
    const out = [];
    const vus = new Set();
    // Le repere est DERIVE du controle (balise + id + libelle), pas de son rang.
    //
    // Il valait « c » + l'index de la boucle. Or on re-liste apres chaque
    // navigation, et le rang d'un controle change des qu'un noeud apparait ou
    // disparait au-dessus de lui — une carte chargee, une banniere fermee.
    // Tous les reperes se decalaient alors d'un cran, `[data-audit="cN"]`
    // ne designait plus rien, et l'audit rendait « DISPARU » pour la quasi
    // totalite des controles suivant la premiere navigation. Le rapport
    // comptait ainsi des centaines de faux DISPARU, qui masquaient les vrais.
    const cleStable = (e, libelle) => {
        const brut = e.tagName + '|' + (e.id || '') + '|' + libelle;
        let h = 0;
        for (let k = 0; k < brut.length; k++) { h = (h * 31 + brut.charCodeAt(k)) | 0; }
        return 'c' + (h >>> 0).toString(36);
    };
    document.querySelectorAll('button,a[href],[role="button"],input[type=checkbox],select')
        .forEach((e) => {
            if (!visible(e)) return;
            const libelle = (e.getAttribute('aria-label') || e.getAttribute('title')
                || (e.textContent || '').trim() || e.tagName).replace(/\s+/g, ' ').slice(0, 46);
            // Un même libellé répété (cartes d'une grille) : un exemplaire suffit.
            const cle = e.tagName + '|' + libelle;
            if (vus.has(cle)) return;
            vus.add(cle);
            const ref = cleStable(e, libelle);
            e.setAttribute('data-audit', ref);
            // Un nom accessible qui ne contient AUCUNE lettre ni chiffre n'en
            // est pas un : un lecteur d'ecran annonce alors « guillemet simple
            // gauche » pour ‹ , « croix de multiplication » pour ✕. Le
            // controle existe, il est atteignable au clavier, et personne ne
            // peut savoir ce qu'il fait sans le voir. Le releve statique du
            // HTML ne suffisait pas : la moitie de ces boutons est fabriquee
            // en JavaScript.
            const nomUtile = /[\p{L}\p{N}]{2,}/u.test(libelle);
            out.push({
                ref,
                libelle,
                sansNom: !nomUtile,
                tag: e.tagName.toLowerCase() + (e.id ? '#' + e.id : ''),
                href: e.getAttribute('href') || null,
                // Un lien `target="_blank"` ouvre un ONGLET : la page courante
                // ne bouge pas d'un pixel, et l'audit le declarait donc INERTE.
                // « Code source », « Signaler un bug », « Versions » et
                // « Licence » remontaient ainsi sur presque chaque page —
                // une trentaine de faux inertes pour quatre liens qui
                // marchent parfaitement.
                nouvelOnglet: e.getAttribute('target') === '_blank',
                // Un lien vers la page ou l'on EST DEJA ne peut rien changer.
                // Le pied de page en porte un sur chaque page (« Importer un
                // fichier » depuis import.html) : il marche parfaitement, et il
                // etait compte comme inerte.
                memePage: e.tagName === 'A'
                    && !!e.href
                    && e.href.split('#')[0] === location.href.split('#')[0],
                destructif: DESTRUCTIF.test(libelle),
                // Un `select` natif s'ouvre HORS de la page : rien à mesurer.
                listeNative: e.tagName === 'SELECT',
                // Un contrôle DÉJÀ dans l'état qu'il pose n'est pas mesurable.
                //
                // Deux fois de suite, la liste « à corriger » a été occupée par
                // un contrôle en parfait état de marche : « Double » d'abord,
                // puis « Couleur d'accentuation Bleu ». Tous deux posent une
                // valeur — et cette valeur était déjà posée, par la passe
                // précédente. Cliquer ne change alors ni classe, ni texte, ni
                // rien : la signature est identique, et l'outil conclut INERTE.
                //
                // Vérifié à la main dans le navigateur : les deux fonctionnent.
                // Ce n'est donc pas un défaut du produit mais une limite de la
                // mesure, et elle doit se lire comme telle. Un rapport qui
                // envoie réparer ce qui marche coûte plus cher que pas de
                // rapport du tout.
                dejaActif: e.getAttribute('aria-pressed') === 'true'
                    || e.getAttribute('aria-selected') === 'true'
                    || e.hasAttribute('aria-current')
                    || e.classList.contains('active')
                    || e.classList.contains('is-active'),
            });
        });
    return out;
};

/**
 * Le message de garde affiche par la page, s'il y en a un.
 * « Connecte-toi pour voir cette liste » explique a lui seul pourquoi
 * les controles qui suivent ne font rien : c'est un CONTEXTE, pas une
 * panne, et le rapport doit le dire au lieu de laisser conclure.
 */
const CONTEXTE = () => {
    let connecte = null;
    try { connecte = !!(window.API && window.API.isLoggedIn && window.API.isLoggedIn()); } catch (e) { connecte = null; }
    const g = document.querySelector('.empty-state,.lib2-empty,.mh-etat-vide,.cd-guard,.guard,[data-guard]');
    const t = g && (g.innerText || '').replace(/[\s ]+/g, ' ').trim();
    return {
        connecte,
        autonome: !!window.INKO_AUTONOME,
        garde: t ? t.slice(0, 140) : null,
    };
};

/**
 * Amène le contrôle au centre de l'écran. Rend `null` s'il est atteignable,
 * sinon ce qui le recouvre. Le centre compte : au ras du bord, le clic
 * tombait sur le mini-lecteur ou la barre du bas, et « Confidentialité »
 * semblait mener à la bibliothèque.
 */
const DEGAGER = (e) => {
    e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const b = e.getBoundingClientRect();
    // Dans un panneau refermé : plus rien à toucher, donc rien à juger.
    if (!b.width || !b.height || getComputedStyle(e).visibility === 'hidden') return 'absent';
    const h = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    if (!h || h === e || e.contains(h) || h.contains(e) || (h.closest('label') && h.closest('label').contains(e))) return null;
    return h.tagName.toLowerCase() + (h.id ? '#' + h.id : h.classList.length ? '.' + h.classList[0] : '');
};

module.exports = { DESTRUCTIF, SIGNATURE, LISTER, CONTEXTE, DEGAGER };
