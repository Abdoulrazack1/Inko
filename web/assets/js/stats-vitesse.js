// stats-vitesse.js — vitesse de lecture et temps pour rattraper (STA-06)
// ------------------------------------------------------------
// « En moyenne, 4 min par chapitre » et « Il te reste 6 h sur cette série ».
// Le calcul vit sur le hub (`/me/stats/vitesse`) : ici, l'affichage. Sans
// assez de mesures, le bloc le dit au lieu d'inventer un chiffre.
(function () {
    'use strict';
    const MH = window.MH;

    /** « 45 s », « 4 min », « 6 h », « 6 h 20 », « 3 j 4 h ». */
    function duree(s) {
        if (s == null || !Number.isFinite(s)) return '';
        if (s < 60) return `${Math.max(1, Math.round(s))} s`;
        const min = Math.round(s / 60);
        if (min < 60) return `${min} min`;
        const h = Math.floor(min / 60), m = min % 60;
        if (h < 48) return m && h < 10 ? `${h} h ${String(m).padStart(2, '0')}` : `${Math.round(min / 60)} h`;
        const j = Math.floor(h / 24), hr = h % 24;
        return hr ? `${j} j ${hr} h` : `${j} j`;
    }

    function phraseVitesse(r) {
        if (!r || r.secondesParChapitre == null) {
            return 'Pas encore assez de lectures mesurées pour connaître ton rythme. Il faut au moins 3 jours de lecture dans Inko sur les trois derniers mois.';
        }
        return `En moyenne, ${duree(r.secondesParChapitre)} par chapitre, mesuré sur ${r.jours} jour${r.jours > 1 ? 's' : ''} de lecture (${r.chapitres} chapitres).`;
    }

    function phraseRattrapage(r) {
        const t = r?.rattrapage;
        if (!t || !t.nombre) return 'Tu es à jour sur toutes tes séries en cours.';
        const chap = `${t.chapitres} chapitre${t.chapitres > 1 ? 's' : ''} non lu${t.chapitres > 1 ? 's' : ''} dans ${t.nombre} série${t.nombre > 1 ? 's' : ''}`;
        return t.secondes != null ? `Pour tout rattraper : environ ${duree(t.secondes)} (${chap}).` : `${chap[0].toUpperCase()}${chap.slice(1)}.`;
    }

    async function monter(el, /** @type {any} */ vignette = () => '') {
        if (!el) return;
        let r;
        try { r = await window.API.me.vitesse(); } catch (e) { el.hidden = true; return; }
        const series = (r.rattrapage?.series || []).slice(0, 5);
        const reste = r.rattrapage?.nombre ? r.rattrapage.secondes : null;
        const chiffres = [[r.secondesParChapitre, 'par chapitre'], [reste, 'pour tout rattraper']].filter(([s]) => s != null);
        const lien = (s) => `serie.html?id=${encodeURIComponent(s.mangaId)}&source=${encodeURIComponent(s.source || '')}`;
        el.innerHTML = String(MH.html`<h2>Vitesse de lecture</h2>
            ${chiffres.length ? MH.html`<ul class="sv-chiffres" aria-hidden="true">${chiffres.map(([s, mot]) => MH.html`<li><b>${duree(s)}</b><span>${mot}</span></li>`)}</ul>` : ''}
            <p class="sv-phrase" id="svVitesse">${phraseVitesse(r)}</p>
            <p class="sv-phrase" id="svRattrapage">${phraseRattrapage(r)}</p>
            ${series.length ? MH.html`<ul class="sv-liste">${series.map((s) => MH.html`<li>${vignette(s.mangaId)}
                <a href="${lien(s)}">${s.titre || s.mangaId}</a>
                <span>${s.secondes != null ? `Il te reste ${duree(s.secondes)}` : `${s.nonLus} non lu${s.nonLus > 1 ? 's' : ''}`}</span></li>`)}</ul>` : ''}`);
        el.hidden = false;
    }

    window.MHStatsVitesse = { monter, duree, phraseVitesse, phraseRattrapage };
})();
