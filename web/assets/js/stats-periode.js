// stats-periode.js — comparer deux périodes de lecture (STA-02)
(function () {
    'use strict';
    const MH = window.MH;
    const deux = (n) => String(n).padStart(2, '0');
    const cle = (d) => `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
    const jour = (s) => { const [a, m, j] = s.split('-').map(Number); return new Date(a, m - 1, j); };
    const dernier = (a, m) => new Date(a, m + 1, 0).getDate();
    const compte = (p) => Math.round((jour(p.au) - jour(p.du)) / 86400000) + 1;

    /**
     * Une période en cours se compare au même nombre de jours de la
     * précédente : le 14 du mois, face à un mois entier, on perdrait toujours.
     */
    function periodes(mode, auj = new Date()) {
        const a = auj.getFullYear(), m = auj.getMonth(), j = auj.getDate();
        if (mode === 'annee') return [{ du: `${a}-01-01`, au: cle(auj) }, { du: `${a - 1}-01-01`, au: cle(new Date(a - 1, m, Math.min(j, dernier(a - 1, m)))) }];
        const av = new Date(a, m - 1, 1);
        return [{ du: cle(new Date(a, m, 1)), au: cle(auj) },
            { du: cle(av), au: cle(new Date(av.getFullYear(), av.getMonth(), Math.min(j, dernier(av.getFullYear(), av.getMonth())))) }];
    }
    /** La période de même longueur, juste avant. */
    function precedente(p) {
        const n = compte(p), d = jour(p.du);
        return { du: cle(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n)), au: cle(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1)) };
    }
    function duree(s) {
        if (s == null) return 'non mesuré';
        const min = Math.round(s / 60);
        return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${deux(min % 60)}`;
    }
    function ecart(a, b) {
        if (a == null || b == null) return '—';
        if (a === b) return '=';
        // Depuis zéro, un pourcentage ne veut rien dire.
        return b ? `${a > b ? '+' : '−'}${Math.abs(Math.round((a - b) / b * 100))} %` : 'nouveau';
    }
    const nom = (p) => (p.du === p.au ? MH.date(jour(p.du)) : `${MH.date(jour(p.du))} – ${MH.date(jour(p.au))}`);

    function monter(el) {
        if (!el) return;
        let mode = 'mois', paire = periodes('mois'), tour = 0;
        el.innerHTML = MH.html`<h2>Comparer deux périodes</h2>
            <div class="sp-choix" role="group" aria-label="Période">${[['mois', 'Ce mois'], ['annee', 'Cette année'], ['libre', 'Choisir les dates']].map(([v, t]) => MH.html`<button type="button" class="puce" data-mode="${v}" aria-pressed="${v === mode}">${t}</button>`)}</div>
            <div class="sp-dates" hidden>${['Période', 'Comparée à'].map((t, i) => MH.html`<fieldset><legend>${t}</legend><label>Du<input type="date" data-p="${i}" data-b="du"></label><label>Au<input type="date" data-p="${i}" data-b="au"></label></fieldset>`)}</div>
            <div class="sp-resultat" aria-live="polite"></div>`;
        const dates = el.querySelector('.sp-dates'), sortie = el.querySelector('.sp-resultat');
        const remplir = () => dates.querySelectorAll('input').forEach((i) => { i.value = paire[i.dataset.p][i.dataset.b]; });

        async function charger() {
            const mon = ++tour;
            if (paire.some((p) => !p.du || !p.au || p.du > p.au)) { sortie.textContent = 'La date de fin doit suivre la date de début.'; return; }
            let r;
            try { r = await Promise.all(paire.map((p) => window.API.me.statsPeriode(p.du, p.au))); }
            catch (e) { if (mon === tour) MH.poserEtatErreur(sortie, e, { onRetry: charger }); return; }
            if (mon !== tour) return;
            const [a, b] = r, lignes = [['Chapitres lus', 'chapitres'], ['Séries lues', 'series'], ['Jours de lecture', 'jours'], ['Temps mesuré', 'secondes']];
            const dit = (x, k) => (k === 'secondes' ? duree(x[k]) : String(x[k]));
            const na = compte(paire[0]), nb = compte(paire[1]);
            if (mode !== 'libre' && !a.chapitres && !b.chapitres) {
                sortie.innerHTML = MH.html`<p class="sp-note">${mode === 'annee' ? 'Rien de lu cette année, ni l’an dernier à la même date.' : 'Rien de lu ce mois-ci, ni le mois dernier à la même date.'}</p>`;
                return;
            }
            // « Ce mois » se lit mieux que deux dates ; les dates restent dessous.
            const noms = { mois: ['Ce mois', 'Mois dernier'], annee: ['Cette année', 'L’an dernier'] }[mode];
            const tete = (i) => (noms ? MH.html`${noms[i]}<small>${nom(paire[i])}</small>` : nom(paire[i]));
            const montrees = lignes.filter(([, k]) => mode === 'libre' || k !== 'secondes' || a[k] != null || b[k] != null);
            sortie.innerHTML = MH.html`<table class="sp-table"><thead><tr><th scope="col"><span class="a11y-invisible">Mesure</span></th><th scope="col">${tete(0)}</th><th scope="col">${tete(1)}</th><th scope="col">Écart</th></tr></thead>
                <tbody>${montrees.map(([t, k]) => MH.html`<tr><th scope="row">${t}</th><td>${dit(a, k)}</td><td>${dit(b, k)}</td><td><span class="sp-ecart" data-sens="${a[k] > b[k] ? 'plus' : a[k] < b[k] ? 'moins' : ''}">${ecart(a[k], b[k])}</span></td></tr>`)}</tbody></table>
                ${mode === 'libre' ? (na === nb ? '' : MH.html`<p class="sp-note">Les deux périodes n’ont pas la même longueur : ${na} et ${nb} jours.</p>`) : MH.html`<p class="sp-note">Comparé au même nombre de jours de la période précédente.</p>`}`;
        }
        el.querySelector('.sp-choix').addEventListener('click', (e) => {
            const b = e.target.closest('[data-mode]');
            if (!b) return;
            mode = b.dataset.mode;
            el.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
            dates.hidden = mode !== 'libre';
            if (mode !== 'libre') paire = periodes(mode);
            remplir(); charger();
        });
        dates.addEventListener('change', (e) => {
            const i = e.target;
            paire[i.dataset.p] = { ...paire[i.dataset.p], [i.dataset.b]: i.value };
            // Changer la première propose la précédente ; la seconde reste libre.
            if (i.dataset.p === '0' && paire[0].du && paire[0].au && paire[0].du <= paire[0].au) { paire[1] = precedente(paire[0]); remplir(); }
            charger();
        });
        charger();
    }
    window.MHStatsPeriode = { monter, periodes, precedente, ecart, duree };
})();
