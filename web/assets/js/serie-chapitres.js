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
            const r = e.target.closest('.chapter-row[data-chap]');
            // UXD-23 : Ctrl+clic commence la sélection, sans passer par le bouton.
            if (!r || (!actif && !((e.ctrlKey || e.metaKey) && !e.target.closest('button')))) return;
            actif = true;
            e.preventDefault(); e.stopPropagation();
            const id = r.dataset.chap, oui = !choisis.has(id);
            const toutes = affiches(), de = toutes.indexOf(ancre), a = toutes.indexOf(id);
            const plage = e.shiftKey && de >= 0 ? toutes.slice(Math.min(de, a), Math.max(de, a) + 1) : [id];
            plage.forEach((x) => { if (oui || plage.length > 1) choisis.add(x); else choisis.delete(x); });
            ancre = id;
            peindre();
        }, true);

        const jusquIci = (c) => o.chapitres().filter((x) => parseFloat(x.chapter) <= parseFloat(c.chapter));
        // La sélection se ferme au clic ; un refus la rouvre telle quelle, pour réessayer.
        const marquer = (lot, lu) => {
            const garde = [...choisis], etait = actif;
            basculer(false);
            return o.marquer(lot, lu).catch(() => { garde.forEach((x) => choisis.add(x)); actif = etait; peindre(); });
        };

        // UXD-23 : le clic droit sur un chapitre. Maj + clic droit rend le menu du navigateur.
        liste.addEventListener('contextmenu', async (e) => {
            const r = e.target.closest('.chapter-row[data-chap]');
            const c = r && !e.shiftKey && window.matchMedia('(any-hover: hover)').matches
                && o.chapitres().find((x) => String(x.id) === r.dataset.chap);
            if (!c) return;
            e.preventDefault();
            const b = r.getBoundingClientRect(), x = e.clientX || b.left + 24, y = e.clientY || b.top + 24;
            try { await window.MH.charger('assets/js/menu-contexte.js'); } catch (err) { window.MH?.err?.('serie-chapitres.js', err); return; }
            const lot = actif && choisis.size > 1 && choisis.has(r.dataset.chap) ? choix() : null;
            const lu = r.classList.contains('chapter-row--read'), signet = r.querySelector('.chapter-bm');
            const tel = (l) => o.telecharger && { ico: 'download', libelle: 'Télécharger', act: () => o.telecharger(l) };
            const entrees = lot ? [
                { ico: 'check', libelle: 'Marquer lus', act: () => marquer(lot, true) },
                { ico: 'oeil', libelle: 'Marquer non lus', act: () => marquer(lot, false) },
                tel(lot), null,
                { ico: 'interdit', libelle: 'Tout désélectionner', act: () => basculer(false) },
            ] : [
                { ico: 'book', libelle: 'Lire ce chapitre', act: () => r.click() },
                // L'application Windows n'a pas d'onglets : elle a une fenêtre de lecture (UXD-25).
                window.MH.lireAPart
                    ? { ico: 'externe', libelle: 'Lire dans une autre fenêtre', act: () => window.MH.lireAPart(r.getAttribute('href')) }
                    : { ico: 'externe', libelle: 'Ouvrir dans un nouvel onglet', act: () => window.open(r.href, '_blank', 'noopener') },
                null,
                { ico: lu ? 'oeil' : 'check', libelle: lu ? 'Marquer non lu' : 'Marquer lu', act: () => marquer([c], !lu) },
                Number.isFinite(parseFloat(c.chapter)) && { ico: 'check', libelle: 'Lu jusqu’ici', act: () => marquer(jusquIci(c), true) },
                signet && { ico: 'bookmark', libelle: signet.classList.contains('on') ? 'Retirer le signet' : 'Ajouter un signet', act: () => signet.click() },
                tel([c]), null,
                { ico: 'plus', libelle: 'Sélectionner', act: () => { actif = true; ancre = r.dataset.chap; choisis.add(ancre); peindre(); } },
            ];
            window.MH.menuContexte({ titre: lot ? `${lot.length} chapitres` : r.querySelector('.chapter-num')?.textContent.trim(),
                x, y, declencheur: r, entrees: entrees.filter((k) => k || k === null) });
        });

        barre.addEventListener('click', (e) => {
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
                if (!Number.isFinite(parseFloat(lot[0]?.chapter))) return;
                lot = jusquIci(lot[0]);
            }
            marquer(lot, k !== 'non-lus');
        });
        peindre();
        /** En sélection, l'en-tête d'un tome le prend ou le rend tout entier. */
        const basculerLot = (ids) => { const plein = ids.every((x) => choisis.has(x)); ids.forEach((x) => (plein ? choisis.delete(x) : choisis.add(x))); peindre(); };
        return { peindre, basculerLot, actif: () => actif };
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

    /**
     * BIB-16 — le tome de chaque chapitre, d'après la source : id → « 3 » ou null.
     * Un chapitre sans tome entre deux du même tome en fait partie. Vide quand
     * la source n'en sait pas assez pour que le rangement aide.
     */
    function tomesDe(chapitres) {
        const l = chapitres.map((c) => ({ id: c.id, n: parseFloat(c.chapter), t: c.volume == null || c.volume === '' ? null : String(c.volume) })).sort((a, b) => a.n - b.n);
        const connus = l.filter((c) => c.t !== null);
        if (new Set(connus.map((c) => c.t)).size < 2 || connus.length * 2 < l.length) return new Map();
        let avant = null;
        l.forEach((c, i) => {
            if (c.t !== null) { avant = c.t; return; }
            if (avant !== null && l.slice(i + 1).find((x) => x.t !== null)?.t === avant) c.t = avant;
        });
        return new Map(l.map((c) => [c.id, c.t]));
    }

    /** Les chapitres d'une liste, regroupés par tome, dans l'ordre où ils arrivent. */
    function parTome(liste, tomes) {
        const m = new Map();
        for (const c of liste) { const t = tomes.get(c.id) ?? null; if (!m.has(t)) m.set(t, []); m.get(t).push(c); }
        return [...m].map(([tome, chapitres]) => ({ tome, chapitres }));
    }

    /** L'en-tête d'un tome : sa couverture quand on l'a, ses chapitres, et où l'on en est. */
    function enteteTome(x, { papier, images }) {
        const MH = window.MH;
        const nums = x.chapitres.map((c) => parseFloat(c.chapter)).filter(Number.isFinite), de = Math.min(...nums), a = Math.max(...nums);
        const n = x.chapitres.length, tome = x.tome === null ? null : Number(x.tome), image = tome === null ? '' : images.get(tome);
        return MH.html`<div class="chap-tome${x.lus === n ? ' lu' : ''}" data-entete role="heading" aria-level="3"><button type="button" data-tome="${x.tome ?? ''}" aria-expanded="${x.ouvert ? 'true' : 'false'}">
            ${MH.brut(MH.icon('chevron', 16))}${images.size ? MH.html`<span class="chap-tome-couv">${image ? MH.html`<img src="${image}" alt="" width="36" height="54" loading="lazy" decoding="async">` : ''}</span>` : ''}
            <span class="chap-tome-nom"><b>${tome === null ? 'Pas encore en tome' : `Tome ${x.tome}`}</b><span class="chap-tome-ch">${nums.length ? (de === a ? `ch. ${de}` : `ch. ${de}–${a}`) : ''}</span></span>
            ${tome !== null && papier.has(tome) ? MH.html`<span class="chap-tome-papier">Sur ton étagère</span>` : ''}
            <span class="chap-tome-lus">${x.lus === n ? 'Lu' : x.lus ? `${x.lus} sur ${n} lus` : `${n} à lire`}</span></button></div>`.toString();
    }

    /** Refait la liste sans prendre le focus à la rangée où l'on est. */
    function surPlace(liste, refaire) {
        const f = document.activeElement, r = liste.contains(f) ? /** @type {HTMLElement} */ (f.closest('[data-tome], [data-chap]')) : null;
        const cle = r && ('tome' in r.dataset ? `[data-tome="${CSS.escape(r.dataset.tome)}"]` : `[data-chap="${CSS.escape(r.dataset.chap)}"]`);
        const rang = r && f !== r ? [...r.querySelectorAll('a, button')].indexOf(f) : -1;
        refaire();
        const neuve = cle && liste.querySelector(cle);
        if (neuve) (rang < 0 ? neuve : neuve.querySelectorAll('a, button')[rang])?.focus({ preventScroll: true });
    }

    window.MHChapitres = { decrireManquants, enteteTome, indexNumero, numerosManquants, parTome, selection, surPlace, tomesDe };
})();
