// bibliotheque-sorties.js — « Sorti récemment » et « À venir », dans l'onglet Mises à jour (ING-04).
//
// Chargé à l'ouverture de l'onglet : la grille s'affiche sans.
(function () {
    'use strict';
    const MH = window.MH, API = window.API;
    /** Ce que la bibliothèque prête : ses séries, ses non-lus et de quoi se redessiner. @type {any} */
    let page = null;

    // ── Vue chronologique : ce qui est sorti, tous titres confondus ──
    // L'onglet « Mises à jour » rangeait par retard de lecture, et restait vide
    // tant qu'on n'avait pas lancé de vérification. Or la date de la dernière
    // sortie est déjà gardée sur chaque favori (migration 22) : on peut dire
    // tout de suite ce qui est sorti aujourd'hui, hier, cette semaine.
    const TRANCHES = [
        { libelle: 'Aujourd’hui', jusqua: 0 },
        { libelle: 'Hier', jusqua: 1 },
        { libelle: 'Cette semaine', jusqua: 7 },
        { libelle: 'Ce mois-ci', jusqua: 30 },
    ];
    /** Favoris sortis depuis 30 jours, par tranche, du plus récent au plus ancien. */
    function grouperParSortie(liste, maintenant = new Date()) {
        const minuit = new Date(maintenant); minuit.setHours(0, 0, 0, 0);
        const joursDepuis = (d) => Math.max(0, Math.ceil((minuit - new Date(d)) / 86400000));
        const datees = liste
            .filter(f => f.latestAt && !Number.isNaN(new Date(f.latestAt).getTime()))
            .filter(f => new Date(f.latestAt) <= maintenant)
            .sort((a, b) => new Date(b.latestAt) - new Date(a.latestAt));
        const groupes = TRANCHES.map(t => ({ libelle: t.libelle, items: [] }));
        for (const f of datees) {
            const j = joursDepuis(f.latestAt);
            const i = TRANCHES.findIndex(t => j <= t.jusqua);
            if (i >= 0) groupes[i].items.push(f);
        }
        return groupes.filter(g => g.items.length);
    }
    function renderChronologie() {
        const el = document.getElementById('updChrono');
        if (!el) return;
        const groupes = grouperParSortie(page.liste());
        if (!groupes.length) { el.hidden = true; el.innerHTML = ''; el.removeAttribute('aria-labelledby'); return; }
        el.hidden = false;
        el.setAttribute('aria-labelledby', 'updChronoTitre');
        el.innerHTML = `<h2 class="upd-chrono-titre" id="updChronoTitre">Sorti récemment</h2>`
            + groupes.map((g, i) => `<div class="upd-chrono-groupe">
                <div class="upd-chrono-tete"><h3 class="upd-chrono-tranche">${MH.esc(g.libelle)} <span class="cnt">${g.items.length}</span></h3>
                    ${g.items.some(f => page.unreadCount(f) !== 0) && API.isLoggedIn() ? `<button class="btn btn-ghost btn-sm" data-nouv="dl" data-groupe="${i}">Tout télécharger</button>
                    <button class="btn btn-ghost btn-sm" data-nouv="lu" data-groupe="${i}">Tout marquer lu</button>` : ''}</div>
                ${g.items.map(f => {
                    const u = page.unreadCount(f);
                    const unit = MH.unitLabel(f.source, { short: true });
                    return `<a class="upd-chrono-ligne" href="serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || '')}">
                        <img src="${MH.cover(f.cover, MH.placeholderCover(f.mangaId))}" alt="" loading="lazy" decoding="async">
                        <span class="upd-chrono-nom">${MH.esc(page.titreLisible(f))}</span>
                        <span class="upd-chrono-meta">${f.lastChapter != null ? `${MH.esc(unit)} ${MH.esc(String(f.lastChapter))}` : ''}${u > 0 ? ` · <strong>${u} non lu${u > 1 ? 's' : ''}</strong>` : ''} · ${MH.esc(MH.relTime(f.latestAt))}</span>
                    </a>`;
                }).join('')}
            </div>`).join('');
        // MAJ-01 : agir sur tout un groupe.
        window.MHNouveautes.brancher(el, groupes.map(g => ({ items: g.items.map(f => ({ mangaId: f.mangaId, source: f.source, title: page.titreLisible(f), cover: f.cover, nonLus: page.unreadCount(f) })) })), (ids, lus) => {
            ids.forEach(id => {
                const avant = page.nouveautes[id], f = page.favs.find(x => x.mangaId === id);
                if (lus) { avantLecture.set(id, { avant, nonLus: f?.unreadCount }); page.nouveautes[id] = { unreadCount: 0, latest: avant?.latest, hasNew: false }; if (f) f.unreadCount = 0; return; }
                const a = avantLecture.get(id);
                if (a?.avant) page.nouveautes[id] = a.avant; else delete page.nouveautes[id];
                if (f) f.unreadCount = a?.nonLus;
            });
            page.rendre(); renderChronologie();
        });
    }
    const avantLecture = new Map();   // pour « Annuler » : le compte de non-lus d'avant

    // ── FEA-18 : à venir — la prochaine sortie, estimée ──────────
    // Le rythme de parution est déjà mesuré sur chaque favori (migration 27 :
    // écart médian entre les dix dernières sorties, « hebdo » ou « mensuel »
    // quand il est régulier). Dernière sortie + écart = la prochaine, à un
    // jour ou deux près. On ne l'affiche QUE pour un rythme régulier : pour
    // une série irrégulière ou à l'arrêt, une date serait une invention.
    //
    // Une sortie attendue et pas encore vue passe « En retard », mais pas
    // indéfiniment : au-delà d'un écart entier de retard, la série est
    // probablement en pause, et la garder ici serait du bruit.
    const TRANCHES_AVENIR = [
        { libelle: 'En retard', jusqua: -1 },
        { libelle: 'Aujourd’hui', jusqua: 0 },
        { libelle: 'Demain', jusqua: 1 },
        { libelle: 'Cette semaine', jusqua: 7 },
        { libelle: 'Dans deux semaines', jusqua: 14 },
    ];
    const RYTHMES_DATABLES = new Set(['hebdo', 'mensuel']);
    /** Sorties attendues dans les 14 jours, par tranche, la plus proche d'abord. */
    function grouperAVenir(liste, maintenant = new Date()) {
        const JOUR = 86400000;
        const minuit = new Date(maintenant); minuit.setHours(0, 0, 0, 0);
        const groupes = TRANCHES_AVENIR.map(t => ({ libelle: t.libelle, items: [] }));
        const datees = [];
        for (const f of liste || []) {
            if (!RYTHMES_DATABLES.has(f.rythme) || !(f.rythmeJours > 0)) continue;
            if (f.status === 'completed' || f.status === 'dropped') continue;
            const derniere = new Date(f.latestAt).getTime();
            if (!Number.isFinite(derniere)) continue;
            const attendu = new Date(derniere + f.rythmeJours * JOUR);
            const jourAttendu = new Date(attendu); jourAttendu.setHours(0, 0, 0, 0);
            const dans = Math.round((jourAttendu - minuit) / JOUR);
            if (dans < 0 && -dans > f.rythmeJours) continue;   // probablement en pause
            datees.push({ f, attendu, dans });
        }
        datees.sort((a, b) => a.attendu - b.attendu);
        for (const d of datees) {
            const i = TRANCHES_AVENIR.findIndex(t => (t.jusqua < 0 ? d.dans < 0 : d.dans <= t.jusqua));
            if (i >= 0) groupes[i].items.push({ ...d.f, attendu: d.attendu.toISOString(), dans: d.dans });
        }
        return groupes.filter(g => g.items.length);
    }
    function renderAVenir() {
        const el = document.getElementById('updAVenir');
        if (!el) return;
        const groupes = grouperAVenir(page.liste());
        if (!groupes.length) { el.hidden = true; el.innerHTML = ''; el.removeAttribute('aria-labelledby'); return; }
        el.hidden = false;
        el.setAttribute('aria-labelledby', 'updAVenirTitre');
        el.innerHTML = `<div class="upd-chrono-tete"><h2 class="upd-chrono-titre" id="updAVenirTitre">À venir</h2><a class="btn btn-ghost btn-sm" href="calendrier.html">Voir le calendrier</a></div>
            <p class="upd-avenir-note">Estimé d’après le rythme des dernières sorties, à un jour ou deux près.</p>`
            + groupes.map(g => `<div class="upd-chrono-groupe">
                <h3 class="upd-chrono-tranche">${MH.esc(g.libelle)} <span class="cnt">${g.items.length}</span></h3>
                ${g.items.map(f => {
                    const unit = MH.unitLabel(f.source, { short: true });
                    const suivant = f.lastChapter != null && Number.isFinite(Number(f.lastChapter)) ? `${unit} ${Math.floor(Number(f.lastChapter)) + 1} · ` : '';
                    const quand = f.dans < 0 ? `attendu le ${MH.date(f.attendu)}` : `vers le ${MH.date(f.attendu)}`;
                    return `<a class="upd-chrono-ligne" href="serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || '')}">
                        <img src="${MH.cover(f.cover, MH.placeholderCover(f.mangaId))}" alt="" loading="lazy" decoding="async">
                        <span class="upd-chrono-nom">${MH.esc(page.titreLisible(f))}</span>
                        <span class="upd-chrono-meta">${MH.esc(suivant)}<span>${MH.esc(quand)}</span> · <span>${MH.esc(page.libelleRythme(f))}</span></span>
                    </a>`;
                }).join('')}
            </div>`).join('');
    }

    /** Rien de sorti, rien d'attendu : l'onglet le dit au lieu de rester blanc. */
    function direSiVide() {
        const el = document.getElementById('updList');
        const vide = ['updAVenir', 'updChrono'].every((id) => document.getElementById(id)?.hidden !== false);
        if (!vide) { el?.querySelector('[data-sorties-vide]')?.remove(); return; }
        if (!el || el.firstChild) return;   // le résultat d'une vérification reste
        const suivies = page.liste().length;
        const v = MH.poserEtatVide(el, suivies
            ? { signe: ['待', 45], titre: 'Rien de sorti ce mois-ci', texte: 'Lance une vérification : les nouveaux chapitres de tes séries se rangent ici, du plus récent au plus ancien.' }
            : { signe: ['待', 45], titre: 'Aucune série suivie', texte: 'Ajoute une série à ta bibliothèque : ses nouveaux chapitres apparaîtront ici.', actions: [{ libelle: 'Parcourir le catalogue', href: 'catalogue.html' }] });
        v?.setAttribute('data-sorties-vide', '');
    }

    window.MHSorties = {
        /** @param {any} contexte */
        rendre(contexte) { page = contexte; renderAVenir(); renderChronologie(); direSiVide(); },
    };
})();
