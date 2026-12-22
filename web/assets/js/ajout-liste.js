// ajout-liste.js — ranger une série dans une liste depuis sa carte (AMEL-39)
//
// Sorti de global.js (ARC-01) : chargé par `MH.charger` au premier clic.
(function () {
    'use strict';
    const MH = window.MH;

    /** `d` : les données du bouton (data-addlist, data-src, data-title, data-cover). */
    window.MH.ajouterAListe = async function (d) {
        let listes = [];
        try { listes = await API.me.listesARemplir(); } catch (err) { MH.toast('Listes indisponibles'); return; }

        const meta = {
            source: d.src || undefined,
            title:  d.title || undefined,
            cover:  d.cover || undefined,
        };
        const id = d.addlist;

        // Aucune liste : on propose d'en créer une plutôt que d'annoncer un
        // vide — c'est le premier usage, et il ne doit pas être un cul-de-sac.
        if (!listes.length) {
            const nom = await MH.prompt('Tu n’as pas encore de liste. Nom de la première ?',
                { placeholder: 'ex. À lire', okText: 'Créer et ajouter' });
            if (!nom || !nom.trim()) return;
            try {
                const l = await API.me.createList({ name: nom.trim() });
                await API.me.addToList(l.id, id, meta);
                MH.toast(`Ajouté à « ${nom.trim()} »`);
            } catch (err) { MH.toastErreur(err); }
            return;
        }

        const choix = await MH.prompt(`Ajouter « ${d.title || id} » à une liste`, {
            message: listes.map((l, i) => `${i + 1}. ${l.name}`).join('\n') + `\n${listes.length + 1}. Nouvelle liste…`,
            value: '1', okText: 'Ajouter',
        });
        const n = parseInt(choix, 10);
        if (!(n >= 1 && n <= listes.length + 1)) return;

        try {
            let cible = listes[n - 1];
            if (n === listes.length + 1) {
                const nom = await MH.prompt('Nom de la nouvelle liste', { placeholder: 'ex. Pépites', okText: 'Créer' });
                if (!nom || !nom.trim()) return;
                cible = await API.me.createList({ name: nom.trim() });
            }
            await API.me.addToList(cible.id, id, meta);
            MH.toast(`Ajouté à « ${cible.name} »`);
        } catch (err) { MH.toastErreur(err); }
    };
})();
