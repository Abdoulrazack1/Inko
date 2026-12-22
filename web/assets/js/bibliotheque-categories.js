// bibliotheque-categories.js — chaque catégorie à sa façon (BIB-10)
//
// Deux choses : un tri et un affichage retenus par catégorie, si on le
// demande ; et l'ordre des catégories, à la souris ou au doigt.
// Le rythme de vérification, « jamais » compris, se règle dans « Mises à jour ».
(function () {
    'use strict';
    const CLE = 'libCatReglages', MAX = 100;

    function valider(v) {
        try { v = typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { v = null; }
        const par = new Map();
        for (const [cat, r] of Object.entries(v?.par || {}).slice(0, MAX)) {
            if (r && typeof r.tri === 'string') par.set(cat, { tri: r.tri, vue: ['list', 'table', 'dos'].includes(r.vue) ? r.vue : 'grid' });
        }
        return { actif: v?.actif === true, par };
    }
    let etat = null;
    const lire = () => (etat ||= valider(window.Storage?.getPref?.(CLE)));
    // En texte : le serveur FUSIONNE les objets, et une catégorie retirée
    // y reviendrait.
    const texte = () => JSON.stringify({ actif: lire().actif, par: Object.fromEntries(lire().par) });
    function ecrire() {
        window.Storage?.setPref?.(CLE, texte());
        if (window.API?.isLoggedIn?.()) window.API.me.saveSettings({ [CLE]: texte() }).catch(() => { /* l'appareil les garde */ });
    }

    /** Ce que le compte a retenu l'emporte sur l'appareil. */
    function recevoir(duCompte) {
        if (duCompte === undefined || duCompte === null) return;
        etat = valider(duCompte);
        window.Storage?.setPref?.(CLE, texte());
    }
    /** Sans réglage propre, une catégorie suit « Tout ». */
    const pour = (cat) => (lire().actif ? lire().par.get(cat) || lire().par.get('__all') || null : null);
    function retenir(cat, reglage) {
        if (!lire().actif) return;
        lire().par.set(cat, { tri: reglage.tri, vue: reglage.vue });
        ecrire();
    }
    /** Les réglages déjà faits restent en réserve quand on décoche. */
    function activer(oui, cat, reglage) {
        lire().actif = oui;
        if (oui && !lire().par.has('__all')) lire().par.set('__all', { ...reglage });
        if (oui && !lire().par.has(cat)) lire().par.set(cat, { ...reglage });
        ecrire();
    }
    /** `nouveau` nul : la catégorie est supprimée. */
    function renommer(ancien, nouveau) {
        const r = lire().par.get(ancien);
        if (!r) return;
        lire().par.delete(ancien);
        if (nouveau && !lire().par.has(nouveau)) lire().par.set(nouveau, r);
        ecrire();
    }

    // ── Glisser pour ranger ──────────────────────────────────
    // Événements « pointer » et non glisser-déposer natif, que le toucher
    // n'a pas. Au clavier, les boutons ↑ ↓ font la même chose.
    function glisser(liste, surOrdre) {
        liste.addEventListener('pointerdown', (e) => {
            const poignee = e.target.closest('.lib-catmgr-poignee'), li = poignee?.closest('li');
            if (!li || e.button) return;
            e.preventDefault();
            const avant = [...liste.children];
            li.classList.add('est-glisse');
            const bouger = (ev) => {
                const suivant = [...liste.children].find((x) => x !== li && ev.clientY < x.getBoundingClientRect().top + x.offsetHeight / 2) || null;
                if (suivant !== li.nextElementSibling) liste.insertBefore(li, suivant);
            };
            const finir = (ev) => {
                document.removeEventListener('pointermove', bouger);
                document.removeEventListener('pointerup', finir);
                document.removeEventListener('pointercancel', finir);
                li.classList.remove('est-glisse');
                if (ev.type === 'pointercancel') { avant.forEach((x) => liste.append(x)); return; }
                const ordre = [...liste.children];
                if (ordre.some((x, i) => x !== avant[i])) surOrdre(ordre.map((x) => avant.indexOf(x)));
            };
            // Sur le document : déplacer la ligne dans la page ferait perdre à la
            // poignée la capture du pointeur.
            document.addEventListener('pointermove', bouger);
            document.addEventListener('pointerup', finir);
            document.addEventListener('pointercancel', finir);
        });
    }

    window.MHCategories = { actif: () => lire().actif, activer, glisser, pour, recevoir, renommer, retenir };
})();
