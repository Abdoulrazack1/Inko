// ============================================================
// parametres-sommaire.js — le sommaire des réglages
// ------------------------------------------------------------
// Trente-cinq cartes en une colonne, sans repère : on défilait en cherchant
// des yeux. Les cartes sont rangées par thème dans parametres.html
// (`data-groupe`), et ce sommaire mène à chacune. À gauche sur grand écran,
// il déplie le thème où l'on se trouve ; ailleurs, une rangée de thèmes
// reste sous l'en-tête.
//
// Beaucoup de cartes n'existent que pour certains comptes ou certains
// appareils : le sommaire suit ce qui est VISIBLE, recherche comprise.
// ============================================================
(function () {
    'use strict';
    const GROUPES = {
        compte: 'Compte et sécurité', lecture: 'Lecture et apparence', contenu: 'Contenu',
        appareils: 'Appareils et application', donnees: 'Données', hub: 'Hub', aide: 'Aide',
    };
    const nav = document.getElementById('setSommaire');
    const cartes = [...document.querySelectorAll('.set-card[data-groupe]')];
    if (!nav || !cartes.length) return;

    cartes.forEach((c, i) => { if (!c.id) c.id = 'reglages-' + c.dataset.groupe + '-' + i; });
    const visible = (c) => !c.hidden && c.style.display !== 'none' && !c.classList.contains('sr-filtre');
    const nom = (c) => c.querySelector('h2')?.textContent.trim() || '';

    let signature = '';
    function peindre() {
        const vues = cartes.filter(visible);
        const nouvelle = vues.map((c) => c.id + nom(c)).join('|');
        if (nouvelle === signature) return;
        signature = nouvelle;
        nav.innerHTML = MH.html`<ul>${Object.entries(GROUPES).map(([cle, titre]) => {
            const dans = vues.filter((c) => c.dataset.groupe === cle);
            return dans.length ? MH.html`<li data-groupe="${cle}">
                <a class="set-som-groupe" href="${'#' + dans[0].id}">${titre}</a>
                ${dans.length > 1 ? MH.html`<ul>${dans.map((c) => MH.html`<li><a href="${'#' + c.id}">${nom(c)}</a></li>`)}</ul>` : ''}
            </li>` : '';
        })}</ul>`;
        suivre();
    }

    /** La carte où l'on se trouve : la dernière dont le haut a passé l'en-tête. */
    let courante = '';
    function suivre() {
        const vues = cartes.filter(visible);
        if (!vues.length) return;
        const seuil = window.innerHeight * 0.3;
        const enBas = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4;
        const ici = enBas ? vues[vues.length - 1] : vues.filter((c) => c.getBoundingClientRect().top <= seuil).pop() || vues[0];
        const change = courante !== ici.id;
        courante = ici.id;
        nav.querySelectorAll('li[data-groupe]').forEach((li) => {
            const oui = li.dataset.groupe === ici.dataset.groupe;
            li.classList.toggle('on', oui);
            // Rangée de thèmes : le thème courant reste en vue, sans faire défiler la page.
            if (oui && change && nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: li.offsetLeft - 16 });
        });
        nav.querySelectorAll('a').forEach((a) => {
            const oui = a.hash === '#' + ici.id && !a.classList.contains('set-som-groupe');
            if (oui) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current');
        });
    }

    let prevu = 0;
    const bientot = (f) => () => { cancelAnimationFrame(prevu); prevu = requestAnimationFrame(f); };
    window.addEventListener('scroll', bientot(suivre), { passive: true });
    const veille = new MutationObserver(bientot(peindre));
    cartes.forEach((c) => veille.observe(c, { attributes: true, attributeFilter: ['hidden', 'style', 'class'] }));

    nav.addEventListener('click', (e) => {
        const a = e.target.closest('a');
        const cible = a && document.getElementById(a.hash.slice(1));
        if (!cible) return;
        e.preventDefault();
        cible.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
        history.replaceState(history.state, '', a.hash);
        // Le clavier repart de la carte, pas du sommaire.
        cible.tabIndex = -1;
        cible.focus({ preventScroll: true });
    });
    peindre();
})();
