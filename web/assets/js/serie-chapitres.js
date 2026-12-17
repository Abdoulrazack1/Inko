// serie-chapitres.js — agir sur plusieurs chapitres à la fois, et dire ceux qui manquent.
//
// FIC-01 : sélection multiple (Maj pour une plage). FIC-02 : « Lu jusqu'ici ».
// FIC-04 : les numéros absents de la source.
(function () {
    'use strict';

    /**
     * Les numéros entiers qui manquent entre le premier et le dernier chapitre.
     * Un « 10.5 » tient lieu de 10 : certaines sources ne publient que lui.
     * @param {Array<{chapter: any}>} chapitres
     * @returns {{ n: number, plages: Array<[number, number]> }}
     */
    function numerosManquants(chapitres) {
        const la = [...new Set(chapitres.map((c) => Math.floor(parseFloat(c.chapter))).filter((n) => n >= 0))].sort((a, b) => a - b);
        const plages = []; let n = 0;
        for (let i = 1; i < la.length; i++) {
            if (la[i] - la[i - 1] < 2) continue;
            plages.push([la[i - 1] + 1, la[i] - 1]);
            n += la[i] - la[i - 1] - 1;
        }
        return { n, plages };
    }

    /** « 12, 15–17 et 3 autres trous », ou '' quand rien ne manque. */
    function decrireManquants(chapitres, max = 5) {
        const { n, plages } = numerosManquants(chapitres);
        if (!n) return '';
        const reste = plages.length - max;
        return plages.slice(0, max).map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ')
            + (reste > 0 ? ` et ${reste} autre${reste > 1 ? 's' : ''} intervalle${reste > 1 ? 's' : ''}` : '');
    }

    /**
     * La sélection sur la liste des chapitres.
     * @param {HTMLElement} bloc   contient #chapsList
     * @param {{ chapitres: () => any[], marquer: (c: any[], lu: boolean) => Promise<void>, telecharger: ((c: any[]) => void)|null }} o
     */
    function selection(bloc, o) {
        const liste = bloc.querySelector('#chapsList'), bouton = bloc.querySelector('#chapSelect');
        const choisis = new Set(); let actif = false, ancre = null;
        const barre = document.createElement('div');
        barre.className = 'chap-selection'; barre.hidden = true;
        barre.setAttribute('role', 'toolbar'); barre.setAttribute('aria-label', 'Chapitres sélectionnés');
        barre.innerHTML = `<span class="chap-selection-n" aria-live="polite"></span>
            <button type="button" class="chap-sort-btn" data-sel="tous">Tout sélectionner</button>
            <button type="button" class="chap-sort-btn" data-sel="lus">Marquer lus</button>
            <button type="button" class="chap-sort-btn" data-sel="non-lus">Marquer non lus</button>
            <button type="button" class="chap-sort-btn" data-sel="jusqu-ici" title="Marque ce chapitre et tous les précédents">Lu jusqu'ici</button>
            <button type="button" class="chap-sort-btn" data-sel="telecharger">Télécharger</button>
            <button type="button" class="chap-sort-btn" data-sel="fin">Terminer</button>`;
        liste.before(barre);

        const rangees = () => [...liste.querySelectorAll('.chapter-row[data-chap]')];
        // DS-06 : la liste peut être virtualisée — « Tout sélectionner » et
        // Maj+clic portent alors sur les chapitres AFFICHÉS, posés ou non.
        const affiches = () => (o.affiches ? o.affiches() : rangees().map((r) => r.dataset.chap));
        const choix = () => o.chapitres().filter((c) => choisis.has(String(c.id)));
        function peindre() {
            bloc.classList.toggle('en-selection', actif);
            barre.hidden = !actif;
            bouton.setAttribute('aria-pressed', String(actif));
            rangees().forEach((r) => {
                const oui = actif && choisis.has(r.dataset.chap);
                r.classList.toggle('choisi', oui);
                if (actif) r.setAttribute('aria-selected', String(oui)); else r.removeAttribute('aria-selected');
            });
            const n = choisis.size;
            barre.querySelector('.chap-selection-n').textContent = n ? `${n} chapitre${n > 1 ? 's' : ''}` : 'Touche les chapitres à choisir';
            barre.querySelectorAll('[data-sel]').forEach((b) => {
                const k = b.dataset.sel;
                b.disabled = k === 'jusqu-ici' ? n !== 1 : !['tous', 'fin'].includes(k) && !n;
                if (k === 'telecharger') b.hidden = !o.telecharger;
            });
        }
        function basculer(oui) { actif = oui; if (!oui) { choisis.clear(); ancre = null; } peindre(); }
        bouton.addEventListener('click', () => basculer(!actif));

        // En capture : la rangée est un lien, et porte ses propres boutons.
        liste.addEventListener('click', (e) => {
            if (!actif) return;
            const r = e.target.closest('.chapter-row[data-chap]');
            if (!r) return;
            e.preventDefault(); e.stopPropagation();
            const id = r.dataset.chap, oui = !choisis.has(id);
            const toutes = affiches(), de = toutes.indexOf(ancre), a = toutes.indexOf(id);
            const plage = e.shiftKey && de >= 0 ? toutes.slice(Math.min(de, a), Math.max(de, a) + 1) : [id];
            plage.forEach((x) => { if (oui || plage.length > 1) choisis.add(x); else choisis.delete(x); });
            ancre = id;
            peindre();
        }, true);

        barre.addEventListener('click', async (e) => {
            const b = e.target.closest('[data-sel]');
            if (!b) return;
            const k = b.dataset.sel;
            if (k === 'fin') return basculer(false);
            if (k === 'tous') {
                const toutes = affiches(), plein = toutes.every((x) => choisis.has(x));
                toutes.forEach((x) => (plein ? choisis.delete(x) : choisis.add(x)));
                return peindre();
            }
            let lot = choix();
            if (k === 'telecharger') { o.telecharger(lot); return basculer(false); }
            if (k === 'jusqu-ici') {
                const borne = parseFloat(lot[0]?.chapter);
                if (!Number.isFinite(borne)) return;
                lot = o.chapitres().filter((c) => parseFloat(c.chapter) <= borne);
            }
            b.disabled = true;
            try { await o.marquer(lot, k !== 'non-lus'); basculer(false); } catch (err) { window.MH?.toastErreur?.(err); peindre(); }
        });
        peindre();
        return { peindre };
    }

    /**
     * FIC-06 — la rangée où sauter quand on tape un numéro : celle de ce
     * numéro exactement, sinon la plus proche (« 1050 » sur une source qui
     * saute de 1049 à 1051 mène à 1049 ou 1051, pas nulle part). -1 si la
     * saisie n'est pas un nombre ou si la liste n'a aucun numéro lisible.
     */
    function indexNumero(liste, saisie) {
        const n = parseFloat(String(saisie).trim().replace(',', '.'));
        if (!/^\s*\d+([.,]\d+)?\s*$/.test(String(saisie)) || !Number.isFinite(n)) return -1;
        let meilleur = -1, ecart = Infinity;
        (liste || []).forEach((c, i) => {
            const v = parseFloat(c && c.chapter);
            if (!Number.isFinite(v)) return;
            const d = Math.abs(v - n);
            if (d < ecart) { ecart = d; meilleur = i; }
        });
        return meilleur;
    }

    window.MHChapitres = { decrireManquants, indexNumero, numerosManquants, selection };
})();
