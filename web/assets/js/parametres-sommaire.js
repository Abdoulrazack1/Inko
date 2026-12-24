// ============================================================
// parametres-sommaire.js — les réglages, une rubrique à la fois
// ------------------------------------------------------------
// Trente-cinq cartes à la suite faisaient 11 000 px sur PC et 17 000 px sur
// téléphone. Les cartes sont rangées par rubrique dans parametres.html
// (`data-groupe`) ; une seule rubrique est ouverte.
//   · Téléphone et tablette : la liste des rubriques est la page d'entrée,
//     chacune s'ouvre par-dessus, le retour ramène à la liste.
//   · Grand écran : la liste reste à gauche, sous la recherche, et déplie la
//     rubrique ouverte ; le titre de la page est celui de la rubrique.
// `#cardFoyer` ouvre la rubrique de cette carte et y mène ; `#appareils`
// ouvre la rubrique. La recherche, elle, regarde partout.
//
// Beaucoup de cartes n'existent que pour certains comptes ou certains
// appareils : la liste suit ce qui est VISIBLE, recherche comprise.
// ============================================================
(function () {
    'use strict';
    const cadre = document.querySelector('.set-wrap');
    const nav = document.getElementById('setSommaire');
    const cartes = [...document.querySelectorAll('.set-card[data-groupe]')];
    if (!cadre || !nav || !cartes.length) return;

    const lignes = [...nav.querySelectorAll('li[data-groupe]')];
    const grand = window.matchMedia('(min-width: 1100px)');
    const h1 = cadre.querySelector('h1');
    const tete = /** @type {HTMLElement} */ (cadre.querySelector('.set-head')), quoi = document.getElementById('setQuoi');
    const titrePage = document.title;
    const h1Page = h1.textContent;
    const champ = document.getElementById('setSearch');

    cartes.forEach((c, i) => { if (!c.id) c.id = 'reglages-' + c.dataset.groupe + '-' + i; });
    const visible = (c) => !c.hidden && !c.classList.contains('sr-filtre');
    const nom = (c) => c.querySelector('h2')?.textContent.trim() || '';
    const vuesDe = (groupe) => cartes.filter((c) => c.dataset.groupe === groupe && visible(c));
    const nomDe = (groupe) => nav.querySelector(`li[data-groupe="${groupe}"] b`)?.textContent || '';

    /** Ce que l'adresse demande : une rubrique, ou une carte et sa rubrique. */
    function demande() {
        const cle = decodeURIComponent(location.hash.slice(1));
        if (lignes.some((l) => l.dataset.groupe === cle)) return { groupe: cle, carte: null };
        const carte = cle ? document.getElementById(cle)?.closest('.set-card') : null;
        return { groupe: carte?.dataset.groupe || (grand.matches ? 'compte' : ''), carte };
    }

    let attendue = null;   // une carte demandée qui n'est pas encore affichée
    function aller(carte) {
        attendue = visible(carte) ? null : carte;
        if (attendue) return;
        tenir(carte);
        // Le clavier repart de la carte, pas de la liste.
        carte.tabIndex = -1;
        carte.focus({ preventScroll: true });
    }

    // Les cartes du dessus se remplissent après coup et la repoussaient hors de
    // l'écran : elle garde sa place, tant qu'on n'a touché à rien.
    let lacher = () => {};
    const GESTES = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    function tenir(carte) {
        lacher();
        const caler = () => carte.scrollIntoView({ behavior: 'auto', block: 'start' });
        const veilleur = new ResizeObserver(caler);
        const fin = setTimeout(() => lacher(), 5000);
        lacher = () => {
            veilleur.disconnect(); clearTimeout(fin);
            GESTES.forEach((g) => window.removeEventListener(g, lacher));
        };
        GESTES.forEach((g) => window.addEventListener(g, lacher, { passive: true }));
        caler();
        veilleur.observe(cadre);
    }

    function ouvrir() {
        const { groupe, carte } = demande();
        const change = cadre.dataset.ouvert !== groupe;
        cadre.dataset.ouvert = groupe;
        if (groupe) window.MHRubriques?.ouvrir(groupe);   // ING-05
        // Le titre est celui de la rubrique ; au téléphone, la barre du haut le reprend.
        document.title = groupe && !grand.matches ? 'Inko — ' + nomDe(groupe) : titrePage;
        titrer();
        attendue = null;
        peindre();
        lacher();
        if (carte) aller(carte);
        else if (change) window.scrollTo(0, 0);
    }

    function titrer() {
        const cherche = grand.matches && cadre.hasAttribute('data-cherche');
        h1.textContent = cherche ? 'Résultats' : (nomDe(cadre.dataset.ouvert) || h1Page);
        // L'affiche de la rubrique : son signe, sa couleur, ce qu'on y règle.
        const l = !cherche && lignes.find((x) => x.dataset.groupe === cadre.dataset.ouvert);
        quoi.hidden = !l;
        if (!l) { delete tete.dataset.signe; delete tete.dataset.groupe; return; }
        tete.dataset.signe = l.dataset.signe;
        tete.dataset.groupe = l.dataset.groupe;
        quoi.textContent = l.querySelector('small').textContent;
    }

    let signature = '';
    function peindre() {
        if (attendue && visible(attendue)) aller(attendue);
        const ouvert = cadre.dataset.ouvert;
        const nouvelle = ouvert + '|' + cartes.filter(visible).map((c) => c.id + nom(c)).join('|');
        if (nouvelle !== signature) {
            signature = nouvelle;
            for (const l of lignes) {
                const vues = vuesDe(l.dataset.groupe);
                l.hidden = !vues.length;
                l.classList.toggle('on', l.dataset.groupe === ouvert);
                l.querySelector('ul')?.remove();
                if (l.dataset.groupe === ouvert && vues.length > 1) {
                    l.insertAdjacentHTML('beforeend', String(MH.html`<ul>${vues.map((c) => MH.html`<li><a href="${'#' + c.id}">${nom(c)}</a></li>`)}</ul>`));
                }
            }
        }
        suivre();
    }

    /** La carte où l'on se trouve : la dernière dont le haut a passé l'en-tête. */
    function suivre() {
        const ouvert = cadre.dataset.ouvert;
        const vues = vuesDe(ouvert);
        const seuil = window.innerHeight * 0.3;
        const enBas = window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4;
        const ici = enBas ? vues[vues.length - 1] : vues.filter((c) => c.getBoundingClientRect().top <= seuil).pop() || vues[0];
        nav.querySelectorAll('a').forEach((a) => {
            const cle = a.hash.slice(1);
            const valeur = cle === ouvert ? 'page' : (ici && cle === ici.id ? 'location' : '');
            if (valeur) a.setAttribute('aria-current', valeur); else a.removeAttribute('aria-current');
        });
    }

    let prevu = 0;
    const bientot = (f) => () => { cancelAnimationFrame(prevu); prevu = requestAnimationFrame(f); };
    window.addEventListener('scroll', bientot(suivre), { passive: true });
    const veille = new MutationObserver(bientot(peindre));
    new MutationObserver(titrer).observe(cadre, { attributes: true, attributeFilter: ['data-cherche'] });
    cartes.forEach((c) => veille.observe(c, { attributes: true, attributeFilter: ['hidden', 'style', 'class'] }));

    nav.addEventListener('click', (e) => {
        const a = e.target.closest('a');
        if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        if (champ?.value) { champ.value = ''; champ.dispatchEvent(new Event('input', { bubbles: true })); }
        // Téléphone : la rubrique s'empile, le retour la referme. Grand écran :
        // on passe d'une rubrique à l'autre sans remplir l'historique.
        if (grand.matches) history.replaceState(history.state, '', a.hash);
        else history.pushState(Object.assign({}, history.state, { mhRubrique: true }), '', a.hash);
        ouvrir();
        if (!grand.matches) { const m = document.getElementById('main'); m?.focus({ preventScroll: true }); }
    });

    // La flèche de la barre du haut : de la rubrique à la liste.
    if (window.MH?.navigation) {
        window.MH.navigation.remonter = () => {
            if (grand.matches || !cadre.dataset.ouvert || !history.state?.mhRubrique) return false;
            history.back();
            return true;
        };
    }
    window.addEventListener('popstate', ouvrir);
    window.addEventListener('hashchange', ouvrir);
    grand.addEventListener('change', ouvrir);
    ouvrir();
})();
