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
    const numero = (c) => (c.chapitre == null ? null : Number(c.chapitre));
    const nomChapitre = (c, unite) => (c.chapitre == null ? 'Sans numéro' : `${unite} ${MH.chapNum(c.chapitre)}`);
    /** Du plus récent au plus ancien → des suites : 7, 6, 5, 2 → [7 à 5], [2]. */
    function suites(chapitres) {
        const l = [];
        for (const c of chapitres) {
            const s = l[l.length - 1], n = numero(c);
            if (s && n != null && numero(s.debut) != null && numero(s.debut) - n > 0 && numero(s.debut) - n <= 1) s.debut = c;
            else l.push({ fin: c, debut: c });
        }
        return l;
    }
    function rendreSerie(s) {
        const info = infos.get(s.mangaId) || {}, titre = s.titre || info.titre || s.mangaId;
        const repli = MH.placeholderCover(s.mangaId), unite = MH.unitLabel(s.source, { short: true });
        const fiche = `serie.html?id=${encodeURIComponent(s.mangaId)}&source=${encodeURIComponent(s.source || '')}`;
        const nom = ({ fin, debut }) => (fin === debut ? nomChapitre(fin, unite) : `${unite} ${MH.chapNum(debut.chapitre)} à ${MH.chapNum(fin.chapitre)}`);
        const l = suites(s.chapitres);
        return MH.html`<li class="hi-serie">
            <a class="hi-couv" href="${fiche}" tabindex="-1" aria-hidden="true"><img src="${MH.brut(MH.cover(s.cover || info.cover, repli))}" data-repli="${MH.brut(repli)}" alt="" loading="lazy"></a>
            <div class="hi-corps">
                <a class="hi-titre" href="${fiche}">${titre}</a>
                <p class="hi-lus">${l.slice(0, 4).map((x) => MH.html`<a href="${MH.readerHref(x.fin.mangaId, x.fin.chapterId, x.fin.source)}" title="Relire">${nom(x)}</a>`)}${l.length > 4 ? MH.html`<span>+${l.length - 4}</span>` : ''}</p>
            </div>
            <button type="button" class="df-plus" data-gerer="${s.mangaId}" aria-haspopup="menu" aria-label="Actions : ${titre}">${MH.brut(MH.icon('points', 20))}</button></li>`;
    }
    const lus = (j) => j.series.reduce((n, s) => n + s.chapitres.length, 0);
    function peindre() {
        const el = zone(), filtre = recherche || depart;
        // Rien à filtrer : la barre d'outils n'a rien à y faire.
        document.getElementById('hiOutils').hidden = !lectures.length && !filtre;
        const date = depart && MH.date(new Date((depart - 1) * 1000), 'longue');
        document.getElementById('hiDateTexte').textContent = date || 'Aller à une date';
        const res = document.getElementById('hiResultat');
        res.hidden = !filtre || !lectures.length;
        if (!res.hidden) res.innerHTML = MH.html`<span>${recherche && date ? `« ${recherche} », jusqu’au ${date}` : recherche ? `« ${recherche} »` : `Jusqu’au ${date}`}</span> <button type="button" id="hiRaz">Tout afficher</button>`.toString();
        if (!lectures.length) {
            MH.poserEtatVide(el, filtre
                ? { titre: 'Aucune lecture ne correspond', densite: 'compact', actions: [{ libelle: 'Tout afficher', onClick: toutAfficher }] }
                : { signe: ['跡', 232], titre: 'Rien dans ton historique', texte: 'Lis un chapitre : il apparaîtra ici.', actions: [{ libelle: 'Explorer le catalogue', href: 'catalogue.html' }] });
            return;
        }
        el.innerHTML = MH.html`${ranger(lectures).map((j) => MH.html`<section class="jour hi-jour"><div><h2 class="jour-titre">${MH.titreJour(j.date)}</h2>${lus(j) > 1 ? MH.html`<p class="hi-total">${lus(j)} chapitres</p>` : ''}</div><ul class="hi-series">${j.series.map(rendreSerie)}</ul></section>`)}
            ${suite ? MH.html`<p class="hi-suite"><button type="button" class="btn btn-secondary" id="hiSuite">Remonter plus loin</button></p>` : ''}`.toString();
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
        const rang = plus ? el.querySelectorAll('.hi-titre').length : 0;
        lectures = plus ? [...lectures, ...r.lectures] : r.lectures;
        suite = r.suite;
        peindre();
        // Le bouton a disparu sous le doigt : le clavier reprend à la suite.
        if (plus) el.querySelectorAll('.hi-titre')[rang]?.focus({ preventScroll: true });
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

    // Les gestes rares derrière « ⋯ » : relire, choisir un chapitre, retirer.
    async function menu(btn) {
        const id = btn.dataset.gerer, vus = lectures.filter((l) => l.mangaId === id);
        if (!vus.length) return;
        try { if (!MH.menuContexte) await MH.charger('assets/js/menu-contexte.js'); } catch (e) { MH.toastErreur(e); return; }
        const r = btn.getBoundingClientRect(), titre = vus[0].titre || infos.get(id)?.titre || id;
        MH.menuContexte({ x: r.right, y: r.bottom, declencheur: btn, titre, entrees: [
            { ico: 'book', libelle: 'Voir les chapitres lus', act: () => gerer(id, titre) },
            null,
            { ico: 'corbeille', libelle: 'Retirer de l’historique', danger: true, act: () => retirer({ dataset: { serie: id, titre } }) },
        ] });
    }
    function gerer(id, titre) {
        const vus = lectures.filter((l) => l.mangaId === id), unite = MH.unitLabel(vus[0].source, { short: true });
        const liste = document.createElement('ul');
        liste.className = 'hi-gerer';
        liste.innerHTML = MH.html`${vus.map((c) => MH.html`<li><a href="${MH.readerHref(c.mangaId, c.chapterId, c.source)}">${nomChapitre(c, unite)}</a><small>${MH.date(new Date(c.luLe), 'courte')}</small>
            <button type="button" class="btn btn-ghost btn-sm" data-manga="${id}" data-chapitre="${c.chapterId}" aria-label="Retirer ${nomChapitre(c, unite)}">Retirer</button></li>`)}`.toString();
        const f = MH.feuille({ titre, hauteur: 'filtres', contenu: liste });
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
        // Le champ natif recouvre le bouton : le calendrier s'ouvre au premier appui, au clavier aussi.
        date.addEventListener('click', () => { try { date.showPicker?.(); } catch (e) { /* le navigateur l'ouvre seul */ } });
        document.getElementById('hiResultat').addEventListener('click', (e) => { if (e.target.id === 'hiRaz') { toutAfficher(); champ.focus({ preventScroll: true }); } });
        zone().addEventListener('click', (e) => {
            if (e.target.id === 'hiSuite') { e.target.disabled = true; charger(true); return; }
            const b = e.target.closest('[data-gerer]');
            if (b) menu(b);
        });
        await (window.API?.ready || Promise.resolve());
        if (!window.API.isLoggedIn()) { zone().innerHTML = MH.guestNotice(); return; }
        await MH.loadSourceTypes?.();
        charger();
    });
    window.MHHistorique = { ranger, suites };
})();
