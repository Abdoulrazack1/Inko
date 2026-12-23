// ============================================================
// accueil-clubs.js — mes clubs de lecture sur l'accueil (SOC-09)
// ------------------------------------------------------------
// Chargé par foyer-activite.js quand le hub dit qu'il y en a : l'accueil de
// qui lit seul ne pose aucune question de plus.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;

    function ligne(c, E) {
        const moi = c.membres.find((m) => m.moi) || {}, rang = E.enCours(c.etapes, moi.chapitre), e = c.etapes[rang];
        const hote = (c.membres.find((m) => m.organise) || {}).nom || '';
        const autres = c.membres.filter((m) => m.accepte && !m.moi), devant = autres.filter((m) => m.chapitre > (moi.chapitre || 0)).length;
        const repli = MH.placeholderCover(c.titre);
        return MH.html`<li><a class="chemin ac-club" href="clubs.html?id=${c.id}">
            <span class="ac-couv"><img src="${MH.brut(c.cover ? MH.cover(c.cover, repli) : repli)}" alt="" loading="lazy" decoding="async"></span>
            <span class="chemin-texte"><b data-no-i18n>${c.nom || c.titre}</b>
                ${c.role === 'invite' ? MH.html`<small class="ac-invite">${hote} t’invite à lire à plusieurs</small>`
            : e ? MH.html`<small>${e.nom ? MH.html`<span data-no-i18n>${e.nom}</span>` : MH.html`<span>${E.chapitres(e)}</span>`}</small>${e.pour ? MH.html`<small>${E.echeance(e.pour, MH.date)}</small>` : ''}`
                : MH.html`<small>Tu as tout lu</small>`}
                ${c.role !== 'invite' && e && devant ? MH.html`<small>${devant > 1 ? `${devant} membres sont devant toi` : 'Un membre est devant toi'}</small>` : ''}</span></a></li>`;
    }

    async function poser() {
        const section = document.getElementById('shelfClubs');
        if (!section) return;
        const [{ clubs = [] }] = await Promise.all([window.API.me.clubs(), window.MHClubEtapes ? null : MH.charger('assets/js/clubs-etapes.js')]);
        section.hidden = !clubs.length;
        // Une invitation attend une réponse : elle passe devant.
        const tries = [...clubs].sort((a, b) => Number(b.role === 'invite') - Number(a.role === 'invite'));
        section.querySelector('ul').innerHTML = MH.html`${tries.slice(0, 6).map((c) => ligne(c, window.MHClubEtapes))}`.toString();
    }
    window.MHAccueilClubs = { poser };
})();
