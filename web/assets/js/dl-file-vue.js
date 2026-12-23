// dl-file-vue.js — la file d'attente, telle qu'on la range (DL-04)
// ------------------------------------------------------------
// La file avance sans que la page soit touchée : elle se redessine donc toute
// seule. Mais pas à chaque page reçue — la liste changerait sous le doigt au
// milieu d'un geste. Seule la jauge bouge pendant un téléchargement ; les
// rangées ne sont refaites que si la file elle-même a changé, et jamais
// pendant qu'on en tient une.
//
// Réordonner n'est pas un luxe : sur quarante chapitres, celui qu'on veut lire
// ce soir peut être en trente-huitième position.
(function () {
    'use strict';
    const MH = window.MH;
    let empreinte = '', glisser = null, enRetard = false;

    const titreDe = (it) => `${it.mangaTitle || it.mangaId}`;
    const chapitreDe = (it) => `${MH.unitLabel ? MH.unitLabel(it.source, { short: true }) : 'Ch.'} ${MH.chapNum ? MH.chapNum(it.chapterNum) : it.chapterNum}`;

    /** Ce que dit la deuxième ligne d'une rangée. */
    function etat(it, enCours, rang) {
        if (enCours?.chapterId === it.chapterId) return enCours.total ? `${enCours.fait} pages sur ${enCours.total}` : 'Démarrage…';
        if (it.bloque) return it.erreur || 'Échec';
        return rang === 0 ? 'Le prochain' : 'En attente';
    }

    function rendre() {
        const zone = document.getElementById('dlQueue');
        const F = window.DlFile;
        if (!zone || !F) return;
        if (glisser?.tenue()) { enRetard = true; return; }
        const items = F.liste(), enCours = F.enCours(), pause = F.enPause(), attente = pause ? '' : F.attente();
        const sceau = JSON.stringify([items.map((i) => [i.chapterId, i.bloque, i.erreur]), enCours?.chapterId, pause, attente]);
        if (sceau === empreinte && items.length) { avancer(zone, items, enCours); return; }
        empreinte = sceau;
        if (!items.length) { zone.innerHTML = ''; return; }
        const foyer = document.activeElement?.closest?.('.df-rangee')?.dataset.id, quoi = document.activeElement?.className;
        const rates = items.filter((i) => i.bloque).length;

        zone.innerHTML = MH.html`<section class="df-file" aria-labelledby="dfTitre">
            <div class="df-tete">
                <h2 id="dfTitre">File d’attente</h2>
                <span class="df-compte">${`${items.length} chapitre${items.length > 1 ? 's' : ''}${rates ? ` · ${rates} en échec` : ''}${pause ? ' · en pause' : ''}`}</span>
                <div class="df-gestes">
                    ${attente && !['quota', 'place'].includes(attente) ? MH.html`<button type="button" class="btn btn-secondary btn-sm" id="dlqForcer">Télécharger quand même</button>` : ''}
                    ${rates ? MH.html`<button type="button" class="btn btn-secondary btn-sm" id="dlqRates">Relancer les échecs</button>` : ''}
                    <button type="button" class="btn btn-secondary btn-sm" id="dlqPause">${pause ? 'Reprendre' : 'Mettre en pause'}</button>
                    <button type="button" class="btn btn-ghost btn-sm" id="dlqVider">Vider</button>
                </div>
                ${attente ? MH.html`<p class="dl-attente" role="status">${window.MHDlPage.ATTENTES[attente]}</p>` : ''}
            </div>
            <ul class="df-rangees">${items.map((it, i) => MH.html`<li class="${'df-rangee' + (it.bloque ? ' rate' : '')}" data-id="${it.chapterId}">
                <button type="button" class="df-poignee" aria-label="${`Déplacer ${titreDe(it)}, ${chapitreDe(it)}`}" aria-describedby="dfAide">${MH.brut(MH.glisserRangees.POIGNEE)}</button>
                <img class="df-couv" src="${MH.brut(MH.cover(it.cover, MH.placeholderCover(it.mangaId)))}" alt="" loading="lazy" data-repli="${MH.placeholderCover(it.mangaId)}">
                <div class="df-texte"><span class="df-titre">${`${titreDe(it)} — ${chapitreDe(it)}`}</span><span class="df-etat">${etat(it, enCours, i)}</span>${enCours?.chapterId === it.chapterId ? MH.html`<div class="df-jauge"><i></i></div>` : ''}</div>
                <button type="button" class="df-plus" aria-haspopup="menu" aria-label="${`Actions pour ${titreDe(it)}, ${chapitreDe(it)}`}">${MH.brut(MH.icon('points', 18))}</button>
            </li>`)}</ul>
            <span id="dfAide" hidden>Flèche haut ou bas pour changer de place</span>
        </section>`.toString();
        avancer(zone, items, enCours);
        if (foyer) zone.querySelector(`.df-rangee[data-id="${CSS.escape(foyer)}"] .${quoi === 'df-plus' ? 'df-plus' : 'df-poignee'}`)?.focus({ preventScroll: true });
    }

    /** Pendant un téléchargement : la jauge et le compte, rien d'autre. */
    function avancer(zone, items, enCours) {
        if (!enCours) return;
        const r = zone.querySelector(`.df-rangee[data-id="${CSS.escape(enCours.chapterId)}"]`), it = items.find((i) => i.chapterId === enCours.chapterId);
        if (!r || !it) return;
        r.querySelector('.df-etat').textContent = etat(it, enCours, 0);
        const j = r.querySelector('.df-jauge i');
        if (j) j.style.width = (enCours.total ? Math.round(enCours.fait / enCours.total * 100) : 0) + '%';
    }

    // ── Menu, clavier, boutons ──────────────────────────────
    async function menu(btn) {
        const F = window.DlFile, id = btn.closest('.df-rangee').dataset.id;
        const items = F.liste(), i = items.findIndex((x) => x.chapterId === id), it = items[i];
        if (!it) return;
        try { await MH.charger('assets/js/menu-contexte.js'); }
        catch (e) { MH.err?.('dl-file-vue.js', e); return; }
        const r = btn.getBoundingClientRect(), der = items.length - 1;
        MH.menuContexte({
            titre: `${titreDe(it)} — ${chapitreDe(it)}`, x: r.right, y: r.bottom, declencheur: btn,
            entrees: [
                it.bloque && { ico: 'refresh', libelle: 'Relancer', act: () => F.relancer(id) },
                i > 0 && { ico: 'zap', libelle: 'Télécharger en premier', act: () => F.placer(id, 0) },
                i > 0 && { ico: 'upload', libelle: 'Monter', act: () => F.deplacer(id, -1) },
                i < der && { ico: 'download', libelle: 'Descendre', act: () => F.deplacer(id, 1) },
                i < der && { ico: 'layers', libelle: 'Mettre en dernier', act: () => F.placer(id, der) },
                der > 0 && null,
                { ico: 'corbeille', libelle: 'Retirer de la file', danger: true, act: () => F.retirer(id) },
            ].filter((e) => e || e === null),
        });
    }

    async function clic(e) {
        const F = window.DlFile, b = e.target.closest('button');
        if (!b) return;
        if (b.classList.contains('df-plus')) return menu(b);
        if (b.id === 'dlqForcer') { window.MHDl.passerOutre(); F.reessayer(); }
        if (b.id === 'dlqRates') F.relancerTout();
        // Le chapitre EN COURS va au bout : l'abandonner jetterait les pages
        // déjà prises. On le dit, sinon la jauge qui avance passe pour un bug.
        // Dans l'application Android, la pause est immédiate.
        if (b.id === 'dlqPause') MH.toast?.(!F.basculerPause() ? 'File reprise' : window.INKO_FOND ? 'File en pause' : 'En pause après le chapitre en cours');
        if (b.id === 'dlqVider') {
            const n = F.liste().length;
            if (await MH.confirm('Vider la file d’attente ?', { danger: true, okText: 'Vider',
                message: `${n} chapitre${n > 1 ? 's' : ''} en attente. Ce qui est déjà téléchargé ne bouge pas.` })) { F.vider(); MH.toast?.('File vidée'); }
        }
    }
    document.addEventListener('DOMContentLoaded', () => {
        const zone = document.getElementById('dlQueue');
        if (!zone) return;
        zone.addEventListener('click', clic);
        glisser = MH.glisserRangees(zone, (id, rang) => {
            const bouge = rang !== null && window.DlFile.placer(id, rang);
            if (!bouge && enRetard) rendre();
            enRetard = false;
        });
    });
    window.MHFileVue = { rendre, etat };
})();
