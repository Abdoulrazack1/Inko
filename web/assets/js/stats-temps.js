// stats-temps.js — le temps de lecture par série, source, genre et auteur (STA-03)
// ------------------------------------------------------------
// Le hub compte les tranches de lecture par série (`/me/stats/temps-series`).
// Ici on regroupe, et on montre un VRAI tableau : un lecteur d'écran lit
// ses en-têtes de colonnes, ce qu'un graphique en barres ne donne pas.
//
// Genres et auteurs ne sont pas gardés sur le hub : on prend ceux que
// l'appareil a vus en ouvrant les fiches (`inko_tags_series`,
// `inko_auteurs_series`) ; un auteur corrigé à la main passe devant. Une série de deux genres
// compte dans les deux : le tableau des genres ne s'additionne donc pas, et
// il le dit.
(function () {
    'use strict';
    if (window.MHStatsTemps) return;
    const MH = window.MH;
    const VUES = { serie: 'Série', source: 'Source', genre: 'Genre', auteur: 'Auteur' };
    const FICHIER = 'fichier';          // ce que le lecteur de fichiers importés envoie comme source
    const MAX_LIGNES = 15;
    const SANS = { source: 'Source inconnue', genre: 'Genre inconnu', auteur: 'Auteur non renseigné' };

    function connus(cle) {
        try { return JSON.parse(localStorage.getItem(cle) || '{}') || {}; } catch (e) { return {}; }
    }

    /**
     * Regroupe les séries mesurées. Rend [{ nom, secondes, series, lien? }],
     * du plus long au plus court ; le groupe « inconnu » en dernier.
     */
    function regrouper(series, vue, { tags = {}, auteurs = {}, nomSource = (s) => s, fichiers = {}, lienFichier = (id, type) => window.API.local.lien(id, type) } = {}) {
        if (vue === 'serie') {
            return series.map((s) => s.source === FICHIER ? {
                // Un livre découpé en MP3 compte sous son nom, pas sous celui d'une partie (FMT-08).
                nom: (fichiers[s.mangaId]?.meta?.piste && fichiers[s.mangaId].meta.serie) || fichiers[s.mangaId]?.title || 'Fichier retiré', secondes: s.secondes, series: 1,
                lien: fichiers[s.mangaId] ? lienFichier(s.mangaId, fichiers[s.mangaId].type) : '',
            } : ({ nom: s.titre || s.mangaId, secondes: s.secondes, series: 1, id: s.mangaId,
                lien: `serie.html?id=${encodeURIComponent(s.mangaId)}&source=${encodeURIComponent(s.source || '')}` }));
        }
        const groupes = new Map();
        const ajouter = (cle, nom, s) => {
            const g = groupes.get(cle) || { nom, secondes: 0, series: 0, inconnu: cle === '' };
            g.secondes += s.secondes; g.series += 1;
            groupes.set(cle, g);
        };
        for (const s of series) {
            if (vue === 'source') ajouter(s.source || '', s.source === FICHIER ? 'Mes fichiers' : s.source ? nomSource(s.source) : SANS.source, s);
            else if (vue === 'auteur') {
                const a = String(s.auteur || auteurs[`${s.source || ''}|${s.mangaId}`] || '').trim();
                ajouter(a.toLowerCase(), a || SANS.auteur, s);
            } else if (vue === 'genre') {
                const l = tags[`${s.source || ''}|${s.mangaId}`];
                const genres = Array.isArray(l) && l.length ? [...new Set(l.map((g) => String(g).trim()).filter(Boolean))] : [];
                if (!genres.length) ajouter('', SANS.genre, s);
                for (const g of genres) ajouter(g.toLowerCase(), g, s);
            }
        }
        return [...groupes.values()].sort((a, b) => (a.inconnu - b.inconnu) || b.secondes - a.secondes);
    }

    const duree = (s) => window.MHStatsVitesse?.duree?.(s) || `${Math.round(s / 60)} min`;

    function tableau(lignes, vue, total, vignette) {
        const montrees = lignes.slice(0, MAX_LIGNES);
        const reste = lignes.length - montrees.length;
        const part = (s) => (total ? `${Math.round((s / total) * 100)} %` : '—');
        return MH.html`<table class="stt-table">
            <caption>Temps de lecture par ${VUES[vue].toLowerCase()}${reste > 0 ? `, ${MAX_LIGNES} premiers sur ${lignes.length}` : ''}</caption>
            <thead><tr><th scope="col">${VUES[vue]}</th><th scope="col">Temps</th>${vue === 'serie' ? '' : MH.html`<th scope="col">Séries</th>`}${vue === 'genre' ? '' : MH.html`<th scope="col">Part</th>`}</tr></thead>
            <tbody>${montrees.map((l) => MH.html`<tr>
                <th scope="row">${l.id ? vignette(l.id) : ''}${l.lien ? MH.html`<a href="${l.lien}">${l.nom}</a>` : l.nom}</th>
                <td><span class="stt-barre" style="--stt-part:${total ? Math.max(2, Math.round((l.secondes / (montrees[0]?.secondes || 1)) * 100)) : 0}%" aria-hidden="true"></span>${duree(l.secondes)}</td>
                ${vue === 'serie' ? '' : MH.html`<td>${l.series}</td>`}
                ${vue === 'genre' ? '' : MH.html`<td>${part(l.secondes)}</td>`}
            </tr>`)}</tbody>
        </table>`;
    }

    async function monter(el, vignette = () => '') {
        if (!el) return;
        let r;
        try { r = await window.API.me.tempsSeries(); } catch (e) { el.hidden = true; return; }
        const series = (r && r.series) || [];
        // Sans mesure, « Vitesse de lecture » le dit déjà, juste à côté.
        if (!series.length) { el.hidden = true; return; }
        // Le nom d'un fichier importé est dans « Mes fichiers », pas dans les favoris.
        const fichiers = {};
        if (series.some((s) => s.source === FICHIER)) {
            try { const l = await window.API.local.list(); (l.items || l).forEach((f) => { fichiers[f.id] = f; }); }
            catch (e) { MH.err?.('stats-temps.js', e); }
        }
        let vue = window.Storage?.getPref?.('statsTempsVue');
        if (!VUES[vue]) vue = 'serie';
        const peindre = () => {
            const lignes = regrouper(series, vue, { tags: connus('inko_tags_series'), auteurs: connus('inko_auteurs_series'), nomSource: (s) => MH.sourceName?.(s) || s, fichiers });
            el.innerHTML = String(MH.html`<h2 id="sttTitre">Temps par série, source, genre et auteur</h2>
                <div class="sp-choix" role="group" aria-labelledby="sttTitre">
                    ${Object.entries(VUES).map(([k, v]) => MH.html`<button type="button" data-vue="${k}" aria-pressed="${k === vue}" class="puce">${v}</button>`)}
                </div>
                ${tableau(lignes, vue, r.total, vignette)}
                ${vue === 'auteur' ? MH.html`<p class="stt-note">Les auteurs viennent des fiches ouvertes sur cet appareil, ou de tes corrections.</p>` : ''}
                ${vue === 'genre' ? MH.html`<p class="stt-note">Une série de plusieurs genres compte dans chacun. Les genres viennent des fiches ouvertes sur cet appareil.</p>` : ''}`);
            el.querySelectorAll('[data-vue]').forEach((b) => b.addEventListener('click', () => {
                vue = b.dataset.vue;
                window.Storage?.setPref?.('statsTempsVue', vue);
                peindre();
                el.querySelector(`[data-vue="${vue}"]`)?.focus();
            }));
        };
        peindre();
        el.hidden = false;
    }

    window.MHStatsTemps = { regrouper, monter, VUES };
})();
