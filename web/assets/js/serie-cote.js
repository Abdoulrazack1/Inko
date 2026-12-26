// serie-cote.js — la colonne d'une fiche : où l'on en est, sa note et celles des autres
window.MHSerie = window.MHSerie || {};
window.MHSerie.cote = function (L) {
    'use strict';
    const MH = window.MH, API = window.API;

    function renderSidebar() {
        const el = document.getElementById('serieSidebar');
        if (!el) return;
        // La note et l'avis en cours de frappe survivent à un chapitre marqué lu.
        const noteAvant = el.querySelector('#ratingBody .rate-stars')?.closest('#ratingBody');
        const chapRead = L.chapters.length ? L.chapters.filter(c => L.readChapsSet.has(c.id)).length : L.readChapsSet.size;
        // Zéro chapitre connu : on ne sait pas ce qu'il reste. L'écran annonçait
        // « 0 / 1, 1 restant, 4 min » pour une série sans chapitre.
        const total = L.chapters.length || parseInt(L.manga.lastChapter) || 0;
        const compteLus = total ? chapRead + ' / ' + total : String(chapRead);
        const pct = total ? Math.min(100, Math.round((chapRead / total) * 100)) : 0;

        el.innerHTML = `
        <div class="sidebar-progress">
            <div class="sidebar-progress-header"><h2 class="sidebar-block-title">Ma progression</h2><span class="progress-val">${compteLus}</span></div>
            <div class="progress-bar-big"><div class="progress-fill" style="--part:${pct}%"></div></div>
            ${total ? `<p class="progress-reste">${L.resteALire(Math.max(0, total - chapRead))}</p>` : ''}
            <details class="positions" id="positions" hidden><summary>Positions précédentes</summary><ol id="positionsListe"></ol></details>
        </div>

        <!-- Notes -->
        <div class="sidebar-rating" id="ratingCard">
            <div class="sidebar-block-header"><h2 class="sidebar-block-title">Note</h2></div>
            <div id="ratingBody">Chargement…</div>
        </div>

        <!-- Notes personnelles (privées, synchronisées) -->
        <div class="sidebar-note" id="noteCard">
            <div class="sidebar-block-header"><h2 class="sidebar-block-title">Ma note perso</h2>
                <span id="noteStatus"></span></div>
            <textarea id="noteArea" class="champ" aria-label="Ta note privée sur cette série" placeholder="Note privée : où j'en suis, mon avis, à retenir…"></textarea>
        </div>`;

        if (noteAvant) el.querySelector('#ratingBody').replaceWith(noteAvant); else renderRating();
        renderNote();
        renderPositions();
    }

    // ── POSITIONS PRÉCÉDENTES (FON-05) ──
    // Un chapitre ouvert par erreur déplace la position : le serveur garde les
    // vingt dernières, mais rien ne permettait de les retrouver.
    async function renderPositions() {
        const bloc = document.getElementById('positions');
        if (!bloc || !API.isLoggedIn()) return;
        const histo = await API.me.progressHistory(L.manga.id).catch(() => null);
        // Le plus récent d'abord ; un aller-retour ne répète pas le chapitre.
        const vus = new Set([L.progress?.chapterId]);
        const avant = (Array.isArray(histo) ? histo : []).filter((h) => !vus.has(h.chapterId) && vus.add(h.chapterId));
        if (!avant.length) return;
        document.getElementById('positionsListe').innerHTML = avant.map((h) => `<li>
            <a href="${MH.esc(MH.readerHref(L.manga.id, h.chapterId, h.source || API.sources.current))}">${h.chapter != null && h.chapter !== '' ? `Chapitre ${MH.esc(String(h.chapter))}` : 'Chapitre'}</a>
            <span>${MH.esc(MH.date(h.at, 'courte'))}</span></li>`).join('');
        bloc.hidden = false;
    }

    // ── NOTE PERSONNELLE (UserData : sync + miroir local) ──
    async function renderNote() {
        const area = document.getElementById('noteArea');
        const status = document.getElementById('noteStatus');
        if (!area || !window.UserData) return;
        await UserData.ready();
        const src = API.sources.current;
        area.value = UserData.getNote(L.manga.id, src);
        let t = null;
        area.addEventListener('input', () => {
            if (status) status.textContent = 'Enregistrement…';
            clearTimeout(t);
            t = setTimeout(() => {
                UserData.setNote(L.manga.id, src, area.value);
                if (status) { status.textContent = 'Enregistré'; setTimeout(() => { status.textContent = ''; }, 1500); }
            }, 500);
        });
    }

    // ── NOTES / RATINGS ──
    async function renderRating() {
        const body = document.getElementById('ratingBody');
        if (!body) return;
        let data = { average: null, count: 0, mine: null };
        try { data = await API.ratings.get(L.manga.id); } catch (e) { window.MH?.err?.('serie.js', e); }
        if (!body.isConnected) return;   // la colonne a été refaite pendant l'attente

        // Audit AMEL-47 : la note est stockée sur 10 et affichée en 5 étoiles
        // avec demis — deux fois plus de granularité sans changer le repère
        // visuel auquel les gens sont habitués.
        const maNote10 = data.mine?.rating || 0;      // 0-10
        const avgTxt = data.average != null
            ? `<strong>${(data.average / 2).toFixed(1)}</strong>/5 · ${MH.fmt(data.count)} note${data.count > 1 ? 's' : ''}`
            : 'Aucune note pour l\'instant';

        const myReview = data.mine?.review || '';
        body.innerHTML = `
            ${L.SEUL ? '' : `<div class="note-moyenne">${avgTxt}</div>`}
            <!-- Audit AMEL-49 : sans point de comparaison, une note personnelle
                 ne dit rien — « 4/5 » ne prend son sens qu'à côté de la
                 moyenne du public. -->
            <div id="anilistScore" hidden></div>
            <div class="rate-stars" role="group" aria-label="Noter cette oeuvre">
                ${[1,2,3,4,5].map(n => `
                <span class="rate-star" data-n="${n}">
                    <span class="rate-star-bg" aria-hidden="true"></span>
                    <span class="rate-star-fill" aria-hidden="true" data-fill="${n}" style="--part:${Math.max(0, Math.min(1, maNote10 / 2 - (n - 1))) * 100}%"></span>
                    <button type="button" class="rate-hit rate-hit-half" data-v="${n * 2 - 1}" aria-label="${String(n - 0.5).replace('.', ',')} étoile sur 5"></button>
                    <button type="button" class="rate-hit rate-hit-full" data-v="${n * 2}" aria-label="${n} étoile${n > 1 ? 's' : ''} sur 5"></button>
                </span>`).join('')}
            </div>
            <div id="rateHint">${API.isLoggedIn() ? (maNote10 ? `Ta note : ${(maNote10 / 2).toFixed(1).replace('.', ',')}/5 · clique pour changer` : 'Choisis une étoile (sa moitié gauche : une demie)') : 'Connecte-toi pour noter'}</div>
            ${API.isLoggedIn() ? `
            <div class="my-review">
                <label for="reviewText">Mon avis</label>
                <textarea class="champ" id="reviewText" rows="4" maxlength="4000" aria-label="Mon avis" placeholder="Qu'as-tu pensé de cette œuvre ? (ton avis reste privé pour l'instant)">${MH.esc(myReview)}</textarea>
                <div class="my-review-gestes">
                    <button class="btn btn-ghost btn-sm" id="btnRetirerNote" ${maNote10 ? '' : 'hidden'}>Retirer ma note</button>
                    <button class="btn btn-primary btn-sm" id="btnSaveReview">Enregistrer mon avis</button>
                </div>
                <div class="mes-dates" id="mesDates" hidden></div>
            </div>` : ''}`;

        // Audit AMEL-49 : en arrière-plan, sans bloquer le panneau. Un échec ou
        // une œuvre inconnue d'AniList laisse simplement le bloc masqué —
        // afficher « comparaison indisponible » ajouterait du bruit sans
        // rien apporter.
        L.afficherScoreAniList(maNote10);

        if (!API.isLoggedIn()) return;
        // FIC-14 : début, fin et relectures, au même endroit que la note.
        window.MHSerieDates?.monter(document.getElementById('mesDates'), L.manga.id);

        // `note` est sur 10 ; chaque etoile vaut 2, sa moitie gauche 1.
        let note10 = maNote10;
        let avisEnregistre = myReview || null;
        const remplissages = [...body.querySelectorAll('.rate-star-fill')];
        const peindre = (v10) => remplissages.forEach(f => {
            const n = +f.dataset.fill;
            f.style.width = Math.max(0, Math.min(1, v10 / 2 - (n - 1))) * 100 + '%';
        });
        body.querySelectorAll('.rate-hit').forEach(h => {
            h.addEventListener('mouseenter', () => peindre(+h.dataset.v));
            h.addEventListener('focus', () => peindre(+h.dataset.v));
            h.addEventListener('click', async () => {
                const v = +h.dataset.v, avant = note10;
                const noter = (n) => {
                    note10 = n; peindre(n);
                    document.getElementById('btnRetirerNote').hidden = !n;
                    const hint = document.getElementById('rateHint');
                    if (hint) hint.textContent = n ? `Ta note : ${(n / 2).toFixed(1).replace('.', ',')}/5 · clique pour changer`
                        : 'Clique une étoile (ou sa moitié gauche) pour noter';
                };
                noter(v);
                try {
                    // On garde l'avis deja saisi pour ne pas l'ecraser en notant.
                    const review = document.getElementById('reviewText')?.value.trim() || null;
                    await L.ecrire(() => API.ratings.set(L.manga.id, { rating: v, review }), () => { if (note10 === v) noter(avant); });
                    avisEnregistre = review;
                    // La comparaison au public n'a de sens qu'avec la note
                    // COURANTE : rendue une seule fois, elle serait restée
                    // muette pour quiconque note depuis un panneau vierge.
                    L.afficherScoreAniList(v);
                    MH.toast(`Note ${(v / 2).toFixed(1).replace('.', ',')}/5`);
                } catch (e) { window.MH?.err?.('serie.js', e); }
            });
        });
        body.querySelector('.rate-stars')?.addEventListener('mouseleave', () => peindre(note10));

        // Enregistrer « Mon avis » (§16) — s'appuie sur ratings.review déjà en base.
        document.getElementById('btnSaveReview')?.addEventListener('click', async (e) => {
            if (!note10) { MH.toast('Choisis d\'abord une note (les étoiles) pour publier ton avis'); return; }
            const review = document.getElementById('reviewText').value.trim();
            e.target.disabled = true; const lbl = e.target.textContent; e.target.textContent = '…';
            try {
                await API.ratings.set(L.manga.id, { rating: note10, review: review || null });
                avisEnregistre = review || null;
                MH.toast('Ton avis est enregistré');
            } catch (err) { MH.toastErreur(err); }
            finally { e.target.disabled = false; e.target.textContent = lbl; }
        });

        // La note et l'avis forment un tout : ils partent, et reviennent, ensemble.
        document.getElementById('btnRetirerNote').addEventListener('click', async (e) => {
            const avant = { rating: note10, review: avisEnregistre };
            e.target.disabled = true;
            try { await API.ratings.remove(L.manga.id); }
            catch (err) { e.target.disabled = false; MH.toastErreur(err); return; }
            await renderRating();
            MH.annuler(avant.review ? 'Note et avis retirés' : 'Note retirée', {
                surAnnulation: async () => { await API.ratings.set(L.manga.id, avant); await renderRating(); },
            });
        });
    }

    return { renderRating, renderSidebar };
};
