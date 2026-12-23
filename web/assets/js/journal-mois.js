// journal-mois.js — le journal en un mois : une couverture par jour lu (UXD-116)
// ------------------------------------------------------------
// Le carnet se relit jour après jour ; ici, un mois tient sur un écran. Chaque
// jour porte la série qu'on y a le plus lue. Tout vient de ce que le journal a
// déjà chargé : cette vue ne calcule que des regroupements.
(function () {
    'use strict';
    const MH = window.MH;
    const cle = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const premier = (d, n = 0) => new Date(d.getFullYear(), d.getMonth() + n, 1);

    /**
     * Le mois de `d`. Pure, testée.
     * @param {Array<{ jour: string, series: any[] }>} activite
     * @param {Array<{ createdAt: string }>} notes
     * @returns les cases (null avant le 1er), les totaux, et les séries, la plus lue d'abord
     */
    function mois(activite, notes, d) {
        const debut = premier(d), n = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
        const lus = new Map((activite || []).map((a) => [a.jour, a.series || []])), ecrits = new Map(), series = new Map();
        for (const x of notes || []) { const k = cle(new Date(x.createdAt)); ecrits.set(k, (ecrits.get(k) || 0) + 1); }
        const cases = Array((debut.getDay() + 6) % 7).fill(null);
        let chapitres = 0, jours = 0, nNotes = 0;
        for (let j = 1; j <= n; j++) {
            const jour = new Date(d.getFullYear(), d.getMonth(), j), k = cle(jour), lu = lus.get(k) || [], e = ecrits.get(k) || 0;
            if (lu.length) jours++;
            nNotes += e;
            const du = lu.reduce((t, s) => t + (Number(s.chapitres) || 0), 0);
            chapitres += du;
            for (const s of lu) {
                const v = series.get(s.mangaId) || { ...s, chapitres: 0, jours: 0 };
                v.chapitres += Number(s.chapitres) || 0; v.jours++;
                if (!v.titre && s.titre) { v.titre = s.titre; v.cover = s.cover; }
                series.set(s.mangaId, v);
            }
            cases.push({ jour, cle: k, lu, notes: e, chapitres: du });
        }
        return { cases, jours, chapitres, notes: nNotes, series: [...series.values()].sort((a, b) => b.chapitres - a.chapitres || b.jours - a.jours) };
    }

    const p = (n, mot) => `${MH.nombre(n)} ${mot}${n > 1 ? 's' : ''}`;
    const couverture = (s) => MH.html`<img src="${MH.brut(MH.cover(s.cover, MH.placeholderCover(s.mangaId)))}" alt="" loading="lazy" data-repli="${MH.placeholderCover(s.mangaId)}">`;

    /** Le nom d'une case pour qui ne la voit pas : la date, puis ce qu'elle contient. */
    function nomDuJour(c) {
        const quoi = [];
        if (c.lu.length) quoi.push(c.lu[0].titre || 'Série');
        if (c.lu.length > 1) quoi.push(p(c.lu.length - 1, 'autre') + (c.lu.length > 2 ? ' séries' : ' série'));
        if (c.notes) quoi.push(p(c.notes, 'note'));
        return `${c.jour.toLocaleDateString(MH.locale(), { weekday: 'long', day: 'numeric', month: 'long' })} : ${quoi.join(', ')}`;
    }

    function laCase(c, auj) {
        if (!c) return MH.html`<li class="jm-hors" aria-hidden="true"></li>`;
        const num = c.jour.getDate(), quand = c.cle === auj ? 'auj' : c.cle > auj ? 'apres' : 'avant';
        if (!c.lu.length && !c.notes) return MH.html`<li class="jm-jour" data-quand="${quand}"><span class="jm-num">${num}</span></li>`;
        return MH.html`<li class="jm-jour" data-quand="${quand}"><button type="button" data-jour="${c.cle}" aria-label="${nomDuJour(c)}">
            ${c.lu.length ? couverture(c.lu[0]) : ''}<span class="jm-num">${num}</span>
            ${c.lu.length > 1 ? MH.html`<span class="jm-plus" data-n="${`+${c.lu.length - 1}`}"></span>` : ''}
            ${c.notes ? MH.html`<span class="jm-note">${MH.brut(MH.icon('crayon', 14))}</span>` : ''}</button></li>`;
    }

    let vu = premier(new Date());
    /**
     * @param {HTMLElement} zone
     * @param {{ activite: any[], notes: any[], depuis: Date, versAvant: () => Promise<any>, ouvrir: (jour: string) => void }} o
     *   `depuis` : le plus ancien jour chargé ; `versAvant` va chercher le reste de l'année
     */
    function rendre(zone, o) {
        const auj = cle(new Date()), m = mois(o.activite, o.notes, vu), dernier = premier(new Date());
        const limite = premier(new Date(), -11);
        const lundi = new Date(2024, 0, 1), sem = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, lundi.getDate() + i).toLocaleDateString(MH.locale(), { weekday: 'short' }));
        const tete = m.series[0];
        zone.innerHTML = String(MH.html`<section class="jm" aria-labelledby="jmTitre">
            <header class="jm-tete">
                <h2 id="jmTitre" aria-live="polite">${MH.date(vu, vu.getFullYear() === dernier.getFullYear() ? 'moisPlein' : 'mois')}</h2>
                <div class="jm-nav">
                    ${vu < dernier ? MH.html`<button type="button" class="btn btn-ghost btn-sm" data-pas="0">Ce mois-ci</button>` : ''}
                    <button type="button" class="jm-pas" data-pas="-1" aria-label="Mois précédent" ${vu <= limite ? MH.brut('disabled') : ''}>${MH.brut(MH.icon('chevron', 20))}</button>
                    <button type="button" class="jm-pas" data-pas="1" aria-label="Mois suivant" ${vu >= dernier ? MH.brut('disabled') : ''}>${MH.brut(MH.icon('chevron', 20))}</button>
                </div>
            </header>
            <div class="jm-corps">
                <div class="jm-calendrier">
                    <div class="jm-semaine" aria-hidden="true">${sem.map((j) => MH.html`<span>${j}</span>`)}</div>
                    <ol class="jm-grille">${m.cases.map((c) => laCase(c, auj))}</ol>
                </div>
                <aside class="jm-cote" aria-label="Ce mois en bref">
                    ${tete ? MH.html`<dl class="jm-chiffres">
                        <div><dt>${m.jours > 1 ? 'jours de lecture' : 'jour de lecture'}</dt><dd>${m.jours}</dd></div>
                        <div><dt>${m.chapitres > 1 ? 'chapitres' : 'chapitre'}</dt><dd>${MH.nombre(m.chapitres)}</dd></div>
                        <div><dt>${m.notes > 1 ? 'notes' : 'note'}</dt><dd>${m.notes}</dd></div></dl>
                    <h3>Les plus lues</h3>
                    <ol class="jm-series">${m.series.slice(0, 5).map((s) => MH.html`<li><a href="${`serie.html?id=${encodeURIComponent(s.mangaId)}&source=${encodeURIComponent(s.source || '')}`}">
                        ${couverture(s)}<span><b>${s.titre || 'Série'}</b><small>${s.chapitres ? p(s.chapitres, 'chapitre') : p(s.jours, 'jour')}</small></span></a></li>`)}</ol>`
        : MH.html`<p class="jm-rien">Rien de lu ce mois-là.</p>`}
                </aside>
            </div></section>`);
        zone.querySelectorAll('[data-pas]').forEach((b) => b.addEventListener('click', async () => {
            const pas = Number(b.getAttribute('data-pas'));
            vu = pas ? premier(vu, pas) : dernier;
            if (vu < o.depuis) { zone.querySelector('.jm').setAttribute('aria-busy', 'true'); await o.versAvant(); } else rendre(zone, o);
            /** @type {HTMLElement} */ (zone.querySelector(`[data-pas="${pas}"]:not(:disabled)`) || zone.querySelector('.jm-pas:not(:disabled)'))?.focus();
        }));
        zone.querySelectorAll('[data-jour]').forEach((b) => b.addEventListener('click', () => o.ouvrir(b.getAttribute('data-jour'))));
    }

    window.MHJournalMois = { mois, rendre, nomDuJour };
})();
