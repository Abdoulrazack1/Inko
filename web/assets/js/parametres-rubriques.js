// ============================================================
// parametres-rubriques.js — chaque rubrique amène ses scripts (ING-05)
// ------------------------------------------------------------
// Une seule rubrique est ouverte à la fois, mais la page chargeait d'office les
// scripts des sept : le double de ce qu'il faut pour afficher la première.
// Maintenant : la rubrique ouverte charge les siens, les autres suivent quand
// le navigateur n'a plus rien à faire. Chercher un réglage les amène toutes.
//
//   MHRubriques.ouvrir('hub')          charge les scripts de la rubrique
//   MHRubriques.quand('hub', f)        appelle f une fois qu'ils sont là
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;

    // Écrits en toutes lettres : le contrôle des pages et la liste du mode
    // hors-ligne lisent ces lignes.
    const admin = () => MH.charger('assets/js/api-admin.js');
    const SCRIPTS = new Map([
        ['compte', () => [
            MH.charger('assets/js/profils-reglage.js'), // Le réglage lit verrou.js : sans l'attendre, il arrivait parfois avant lui et la carte restait muette.
            MH.charger('assets/js/verrou.js').then(() => MH.charger('assets/js/verrou-reglage.js')),
            MH.charger('assets/js/cles-acces.js'), MH.charger('assets/js/oidc.js'), MH.charger('assets/js/double-auth.js'),
            MH.charger('assets/js/suivi-services.js'),
        ]],
        ['appareils', () => [MH.charger('assets/js/appairage.js'), MH.charger('assets/js/depuis-navigateur.js'), MH.charger('assets/js/kobo-reglage.js')]],
        ['donnees', () => [
            MH.charger('assets/js/sauvegarde-chiffree.js'), MH.charger('assets/js/sauvegarde-distante.js'),
            MH.charger('assets/js/emplacements.js'), admin().then(() => MH.charger('assets/js/dossiers-surveilles.js')),
            MH.charger('assets/js/import-listes.js'), MH.charger('assets/js/export-mal.js'),
        ]],
        ['hub', () => [
            admin().then(() => MH.charger('assets/js/invitations.js')), admin().then(() => MH.charger('assets/js/parental.js')), admin().then(() => MH.charger('assets/js/quotas-comptes.js')),
            admin().then(() => MH.charger('assets/js/moderation.js')), MH.charger('assets/js/reseau-hub.js'), MH.charger('assets/js/journal-serveur.js'),
            MH.charger('assets/js/oidc.js'), MH.charger('assets/js/jetons-api.js'), MH.charger('assets/js/home-assistant.js'), MH.charger('assets/js/synchro-hubs.js'),
            MH.charger('assets/js/presence-discord.js'), MH.charger('assets/js/moteurs-reglage.js'), MH.charger('assets/js/sante.js'), MH.charger('assets/js/diagnostic.js'),
        ]],
        ['aide', () => [MH.charger('assets/js/diagnostic.js')]],
    ]);

    const demandes = new Map();
    const pretes = new Set();
    const attentes = [];
    /** Les scripts de la rubrique, une fois. Un script qui manque n'empêche pas les autres. */
    function ouvrir(groupe) {
        const rubrique = [...SCRIPTS].find(([nom]) => nom === groupe);
        if (!rubrique) return Promise.resolve();
        if (!demandes.has(groupe)) {
            const erreurs = [];
            demandes.set(groupe, Promise.all(rubrique[1]().map((p) => p.catch((e) => { erreurs.push(e); }))).then(() => {
                // Coupure en route : la prochaine ouverture essaie à nouveau.
                if (erreurs.length) { demandes.delete(groupe); MH.err?.('parametres-rubriques.js', erreurs[0]); }
                pretes.add(groupe);
                for (const a of attentes.splice(0)) quand(a.groupe, a.f);
            }));
        }
        return demandes.get(groupe);
    }
    /** Appelle `f` quand les scripts sont là, sans les demander : c'est la rubrique ouverte qui passe d'abord. */
    function quand(groupe, f) {
        if (pretes.has(groupe)) f(); else attentes.push({ groupe, f });
    }
    const toutes = () => Promise.all([...SCRIPTS.keys()].map(ouvrir));

    // Un geste fait avant que le script de la carte soit là ne se perd pas : il
    // attend, puis se rejoue une fois.
    for (const type of ['click', 'change']) document.addEventListener(type, (e) => {
        const cible = /** @type {HTMLElement} */ (e.target);
        const groupe = /** @type {HTMLElement} */ (cible.closest?.('.set-card[data-groupe]'))?.dataset.groupe;
        if (!groupe || !SCRIPTS.has(groupe) || pretes.has(groupe)) return;
        e.stopImmediatePropagation(); e.preventDefault();
        ouvrir(groupe).then(() => { if (type === 'click') cible.click(); else cible.dispatchEvent(new Event('change', { bubbles: true })); });
    }, true);

    // Le reste suit, une rubrique après l'autre, sans gêner ce qui est à l'écran :
    // certaines cartes n'apparaissent qu'une fois leur script là.
    function suite(restants) {
        if (restants.length) MH.auRepos(() => ouvrir(restants[0]).then(() => suite(restants.slice(1))));
    }
    if (document.readyState === 'complete') suite([...SCRIPTS.keys()]);
    else window.addEventListener('load', () => suite([...SCRIPTS.keys()]), { once: true });
    document.getElementById('setSearch')?.addEventListener('focus', toutes, { once: true });

    window.MHRubriques = { ouvrir, quand, toutes };
})();
