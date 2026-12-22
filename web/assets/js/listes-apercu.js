// listes-apercu.js — voir ce que donne une liste intelligente pendant qu'on la règle (BIB-03)
// ------------------------------------------------------------
// On choisissait des critères à l'aveugle, on enregistrait, puis on ouvrait
// la liste pour découvrir qu'elle était vide. Le hub calcule ici la même
// chose que pour la vraie liste, sans rien enregistrer.
(function () {
    'use strict';
    const MH = window.MH;
    const MONTREES = 6;

    /** « 12 séries », ou pourquoi il n'y en a pas. */
    function phrase(regles, items) {
        if (!Object.keys(regles).length) return MH.html`Choisis au moins un critère : les séries concernées s’affichent ici.`;
        if (!items.length) return MH.html`Aucune série ne correspond pour l’instant.`;
        return items.length >= 500 ? MH.html`<strong>500 séries ou plus</strong> correspondent.`
            : MH.html`<strong>${items.length} série${items.length > 1 ? 's' : ''}</strong> correspond${items.length > 1 ? 'ent' : ''}.`;
    }

    function brancher(modale, reglesSaisies) {
        const q = (id) => modale.querySelector('#' + id);
        const zone = q('listApercu'), compte = q('listApercuCompte'), series = q('listApercuSeries');
        let tour = 0, minuteur = 0, connus = null;

        async function peindre() {
            const mon = ++tour;
            if (!q('listSmart').checked) return;
            const regles = reglesSaisies();
            let items = [];
            if (Object.keys(regles).length) {
                try { items = await window.API.me.apercuListe(regles); }
                catch (e) { if (mon === tour) zone.hidden = true; return; }   // hub ancien ou injoignable : le formulaire suffit
            }
            if (mon !== tour) return;
            zone.hidden = false;
            compte.innerHTML = phrase(regles, items).toString();
            series.innerHTML = MH.html`${items.slice(0, MONTREES).map((s) => MH.html`<li title="${s.title || ''}"><span class="la-couv"><img src="${MH.brut(MH.cover(s.cover, MH.placeholderCover(s.id)))}" alt="" data-repli="${MH.placeholderCover(s.id)}"></span><span class="la-nom">${s.title || s.id}</span></li>`)}`.toString();
        }
        const rafraichir = () => { clearTimeout(minuteur); minuteur = setTimeout(peindre, 200); };

        // Les choix viennent de la bibliothèque : pas de source ni d'étiquette
        // qui ne donneraient rien.
        async function choix(regles) {
            connus ||= window.API.me.favorites().catch(() => { connus = null; return []; });
            const favs = await connus;
            const uniques = (l) => [...new Set(l.filter(Boolean))].sort((a, b) => a.localeCompare(b));
            q('listRuleCategories').innerHTML = MH.html`${uniques(favs.map((f) => f.category)).map((c) => MH.html`<option value="${c}"></option>`)}`.toString();
            const remplir = (id, valeurs, voulu, nom = (v) => v) => {
                const l = voulu && !valeurs.includes(voulu) ? [...valeurs, voulu] : valeurs;
                q(id).innerHTML = MH.html`<option value="">Peu importe</option>${l.map((v) => MH.html`<option value="${v}">${nom(v)}</option>`)}`.toString();
                q(id).value = voulu || '';
            };
            remplir('listRuleSource', uniques(favs.map((f) => f.source)), regles?.source, (s) => MH.sourceName?.(s) || s);
            remplir('listRuleEtiquette', uniques(favs.flatMap((f) => f.etiquettes || [])), regles?.etiquette, (t) => '#' + t);
        }

        q('listRules').addEventListener('input', rafraichir);
        q('listRules').addEventListener('change', rafraichir);
        return {
            rafraichir,
            ouvrir(regles) { zone.hidden = true; choix(regles).then(rafraichir); },
        };
    }

    window.MHListesApercu = { brancher, phrase };
})();
