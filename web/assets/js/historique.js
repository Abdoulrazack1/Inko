// historique.js — tout ce qu'on a lu, depuis le premier jour (STA-04)
(function () {
    'use strict';
    const MH = window.MH;
    let lectures = [], suite = null, recherche = '', depart = null, tour = 0;
    const infos = new Map();       // titre et couverture demandés à la source
    const zone = () => document.getElementById('hiListe');

    /** Par jour, puis par série : dix chapitres d'affilée font une ligne, pas dix. */
    function ranger(liste) {
        const jours = [];
        for (const l of liste) {
            const d = new Date(l.luLe), cle = d.toDateString();
            let j = jours[jours.length - 1];
            if (!j || j.cle !== cle) jours.push(j = { cle, date: d, series: [] });
            let s = j.series.find((x) => x.mangaId === l.mangaId);
            if (!s) j.series.push(s = { mangaId: l.mangaId, source: l.source, titre: l.titre, cover: l.cover, chapitres: [] });
            s.chapitres.push(l);
        }
        // Cochés d'un coup, ils portent la même seconde : l'ordre vient du numéro.
        for (const j of jours) for (const s of j.series) s.chapitres.sort((a, b) => (b.chapitre ?? -1) - (a.chapitre ?? -1));
        return jours;
    }
    function nomJour(d) {
        const hier = new Date(); hier.setDate(hier.getDate() - 1);
        if (d.toDateString() === new Date().toDateString()) return 'Aujourd’hui';
        return d.toDateString() === hier.toDateString() ? 'Hier' : MH.date(d, 'longue');
    }
    const nomChapitre = (c, unite) => (c.chapitre == null ? 'Sans numéro' : `${unite} ${MH.chapNum(c.chapitre)}`);
    function rendreSerie(s) {
        const info = infos.get(s.mangaId) || {}, titre = s.titre || info.titre || s.mangaId;
        const repli = MH.placeholderCover(s.mangaId), unite = MH.unitLabel(s.source, { short: true });
        return MH.html`<li class="hi-serie">
            <img class="hi-couv" src="${MH.brut(MH.cover(s.cover || info.cover, repli))}" data-repli="${MH.brut(repli)}" alt="" loading="lazy">
            <div class="hi-corps">
                <div class="hi-tete"><a class="hi-titre" href="serie.html?id=${encodeURIComponent(s.mangaId)}&source=${encodeURIComponent(s.source || '')}">${titre}</a>
                    <button type="button" class="hi-plus" data-gerer="${s.mangaId}" aria-haspopup="dialog" aria-label="Retirer de l’historique : ${titre}">${MH.brut(MH.icon('points', 18))}</button></div>
                <ul class="hi-chapitres">${s.chapitres.map((c) => {
                    return MH.html`<li><a href="${MH.readerHref(c.mangaId, c.chapterId, c.source)}" title="Relire">${nomChapitre(c, unite)}</a></li>`;
                })}</ul>
            </div></li>`;
    }
    function peindre() {
        const el = zone();
        const filtre = recherche || depart;
        // Rien à filtrer : les deux champs n'ont rien à y faire.
        document.querySelector('.hi-outils').hidden = !lectures.length && !filtre;
        if (!lectures.length) {
            MH.poserEtatVide(el, filtre
                ? { titre: 'Aucune lecture ne correspond', densite: 'compact', actions: [{ libelle: 'Tout afficher', onClick: toutAfficher }] }
                : { icone: 'horloge', titre: 'Rien dans ton historique', texte: 'Lis un chapitre : il apparaîtra ici.', actions: [{ libelle: 'Explorer le catalogue', href: 'catalogue.html' }] });
            return;
        }
        el.innerHTML = MH.html`${ranger(lectures).map((j) => MH.html`<section class="hi-jour"><h2>${nomJour(j.date)}</h2><ul class="hi-series">${j.series.map(rendreSerie)}</ul></section>`)}
            ${suite ? MH.html`<p class="hi-suite"><button type="button" class="btn btn-secondary" id="hiSuite">Remonter plus loin</button></p>` : ''}`;
    }
    function toutAfficher() {
        recherche = ''; depart = null;
        document.getElementById('hiRecherche').value = '';
        document.getElementById('hiDate').value = '';
        charger();
    }

    async function charger(plus) {
        const mon = ++tour, el = zone();
        if (!plus) MH.squelette(el, { n: 6, type: 'ligne' });
        const params = { q: recherche, ...(plus ? suite : depart ? { avant: depart } : {}) };
        let r;
        try { r = await window.API.me.historique(params); }
        catch (e) {
            if (mon !== tour) return;
            if (plus) { MH.toastErreur(e); const b = document.getElementById('hiSuite'); if (b) b.disabled = false; } else MH.poserEtatErreur(el, e, { onRetry: () => charger() });
            return;
        }
        if (mon !== tour) return;
        const rang = plus ? el.querySelectorAll('.hi-chapitres a').length : 0;
        lectures = plus ? [...lectures, ...r.lectures] : r.lectures;
        suite = r.suite;
        peindre();
        // Le bouton a disparu sous le doigt : le clavier reprend à la suite.
        if (plus) el.querySelectorAll('.hi-chapitres a')[rang]?.focus({ preventScroll: true });
        completer();
    }
    // Séries hors bibliothèque : leur source les nomme, dix au plus par page.
    async function completer() {
        const manquent = new Map();
        for (const l of lectures) if (!l.titre && l.source && !infos.has(l.mangaId)) manquent.set(l.mangaId, l.source);
        const lot = [...manquent].slice(0, 10);
        if (!lot.length) return;
        lot.forEach(([id]) => infos.set(id, {}));
        await Promise.allSettled(lot.map(async ([id, src]) => {
            const m = await window.API.mangas.getFrom(src, id);
            if (m?.title) infos.set(id, { titre: m.title, cover: m.coverThumb || m.cover });
        }));
        // Pas sous les doigts de quelqu'un qui navigue au clavier dans la liste.
        if (!zone().contains(document.activeElement)) peindre();
    }

    // Retirer est rare : une croix par chapitre et un bouton par série
    // encombraient chaque ligne. Tout est dans une feuille, derrière « ⋯ ».
    function gerer(id) {
        const vus = lectures.filter((l) => l.mangaId === id);
        const titre = vus[0].titre || infos.get(id)?.titre || id, unite = MH.unitLabel(vus[0].source, { short: true });
        const liste = document.createElement('ul');
        liste.className = 'hi-gerer';
        liste.innerHTML = MH.html`${vus.map((c) => MH.html`<li><span>${nomChapitre(c, unite)}</span><small>${MH.date(new Date(c.luLe), 'courte')}</small>
            <button type="button" class="btn btn-ghost btn-sm" data-manga="${id}" data-chapitre="${c.chapterId}" aria-label="Retirer ${nomChapitre(c, unite)}">Retirer</button></li>`)}`;
        const f = MH.feuille({ titre, hauteur: 'filtres', contenu: liste,
            actions: [{ libelle: 'Retirer toute la série', onClick: (x) => { x.fermer(); retirer({ dataset: { serie: id, titre } }); } }] });
        liste.addEventListener('click', (e) => {
            const b = e.target.closest('[data-chapitre]');
            if (b) { f.fermer(); retirer(b); }
        });
    }

    async function retirer(b) {
        const serie = b.dataset.serie, id = serie || b.dataset.manga;
        const ok = await MH.confirm(serie ? `Retirer toute la série « ${b.dataset.titre} » de ton historique ?` : 'Retirer ce chapitre de ton historique ?', {
            danger: true, okText: 'Retirer',
            message: 'Le chapitre redevient non lu. La série reste dans ta bibliothèque.' });
        if (!ok) return;
        try { await window.API.me.deleteHistoryEntry(id, b.dataset.chapitre); } catch (e) { MH.toastErreur(e); return; }
        lectures = lectures.filter((l) => l.mangaId !== id || (!serie && l.chapterId !== b.dataset.chapitre));
        MH.toast('Retiré de ton historique');
        if (!lectures.length && suite) charger(); else peindre();
        document.getElementById('hiRecherche').focus({ preventScroll: true });
    }

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('historique');
        const champ = document.getElementById('hiRecherche'), date = document.getElementById('hiDate');
        let minuteur;
        champ.addEventListener('input', () => {
            clearTimeout(minuteur);
            minuteur = setTimeout(() => { recherche = champ.value.trim(); charger(); }, 300);
        });
        date.addEventListener('change', () => {
            // Minuit le lendemain, à l'heure d'ici : le jour choisi est inclus.
            const [a, m, j] = date.value.split('-').map(Number);
            depart = date.value ? Math.floor(new Date(a, m - 1, j + 1).getTime() / 1000) : null;
            charger();
        });
        zone().addEventListener('click', (e) => {
            if (e.target.id === 'hiSuite') { e.target.disabled = true; charger(true); return; }
            const b = e.target.closest('[data-gerer]');
            if (b) gerer(b.dataset.gerer);
        });
        await (window.API?.ready || Promise.resolve());
        if (!window.API.isLoggedIn()) { zone().innerHTML = MH.guestNotice(); return; }
        await MH.loadSourceTypes?.();
        charger();
    });
    window.MHHistorique = { ranger };
})();
