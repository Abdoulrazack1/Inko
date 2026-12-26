// bibliotheque-cartes.js — la carte d'une série : ce qu'elle montre, et ce que montre son détail
window.MHBiblio = window.MHBiblio || {};
window.MHBiblio.cartes = function (L) {
    'use strict';
    const MH = window.MH;

    function cardHTML(f, bmSet) {
            const prog = L.progressByManga[f.mangaId];
            const u = L.unreadCount(f);
            const isPin = window.UserData?.isPinned?.(f.mangaId, f.source);
            // Une ligne, pas deux : « À lire · 9 à lire · Pas commencé » disait
            // trois fois la même chose. Sous une couverture, le statut ne se
            // montre que s'il apprend quelque chose (en pause, terminé, abandonné) ;
            // la vue Liste, qui a la place, le montre toujours.
            const parle = ['paused', 'completed', 'dropped'].includes(f.status);
            const st = f.status && L.STATUS[f.status]
                ? `<span class="lib2-statut${parle ? '' : ' lib2-statut--tu'}" style="--statut:${L.STATUS[f.status][1]}">${L.STATUS[f.status][0]}</span>` : '';
            // Progression de lecture : chapitres lus / total connu
            const readN = (L.readByManga[f.mangaId] || []).length;
            const total = Math.max(readN + u, readN, Math.round(f.lastChapter || 0));
            const pct = total > 0 ? Math.min(100, Math.round((readN / total) * 100)) : 0;
            const progBar = readN > 0
                ? `<div class="lib2-progress" title="${readN}/${total} lus (${pct}%)"><div class="lib2-progress-fill" style="--part:${pct}%"></div></div>` : '';
            const href = prog?.chapterId
                ? MH.readerHref(f.mangaId, prog.chapterId, f.source || prog.source)
                : `serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || '')}`;
            const hasBm = bmSet.has(f.mangaId);
            const isSel = L.selected.has(f.mangaId);
            const unit = MH.unitLabel(f.source, { short: true });
            // Épingler et retirer étaient deux boutons arrondis et floutés posés
            // SUR la couverture : 992 surfaces sur cette seule page, deux par
            // œuvre. Ils vivent dans la ligne du titre, à plat, révélés au survol.
            // (Le commentaire reste ici : dans le gabarit, il partait 500 fois
            // dans le DOM.)
            return `
            <a class="lib2-card ${L.selectMode ? 'selectable' : ''} ${isSel ? 'selected' : ''}${window.MHDetail?.ouverte() === f.mangaId ? ' lib2-card--ouverte' : ''}" href="${MH.esc(href)}" data-manga-id="${MH.esc(f.mangaId)}" data-src="${MH.esc(f.source || '')}">
                <div class="lib2-cover">
                    <img src="${MH.cover(f.cover, MH.placeholderCover(f.mangaId))}" alt="${MH.esc(f.title || '')}" loading="lazy" decoding="async">
                    ${L.selectMode ? `<div class="lib2-check${isSel ? ' on' : ''}"></div>` : ''}
                    ${hasBm ? `<div class="dog-ear ${MH.isNovelSource(f.source) ? 'novel' : ''}" title="Contient un signet"></div>` : ''}
                    ${progBar}
                </div>
                <div class="lib2-info">
                    <div class="lib2-ligne">
                        <div class="lib2-title">${MH.esc(L.titreLisible(f))}</div>
                        <button class="lib2-pin ${isPin ? 'on' : ''}" data-pin="${MH.esc(f.mangaId)}" data-src="${MH.esc(f.source || '')}"
                        title="${isPin ? 'Désépingler' : 'Épingler en haut'}" aria-label="Épingler">${MH.icon('pin', 15)}</button>
                        <button class="lib2-del" data-del="${MH.esc(f.mangaId)}" data-title="${MH.esc(f.title || '')}"
                        title="Retirer de ma bibliothèque" aria-label="Retirer">${MH.icon('fermer', 14)}</button>
                        <button type="button" class="lib2-plus" aria-haspopup="menu" aria-label="Actions">${MH.icon('points', 18)}</button>
                    </div>
                    <div class="lib2-sub">${[
                        u > 0 ? `<b class="lib2-nonlus">${u} à lire</b>` : '',
                        st,
                        prog ? `<span>${unit} ${MH.esc(MH.chapNum(prog.chapter))}</span>` : `<span${parle ? ' class="lib2-statut--tu"' : ''}>Pas commencé</span>`,
                        MH.isNovelSource(f.source) ? '<span>roman</span>' : '',
                    ].join('')}</div>
                    ${f.category ? `<div class="lib2-cat">${MH.esc(f.category)}</div>` : ''}
                    ${(f.etiquettes || []).length ? `<div class="lib2-tags">${f.etiquettes.map(t => `<button type="button" class="lib2-tag" data-tag="${MH.esc(t)}" title="Voir les séries étiquetées #${MH.esc(t)}">#${MH.esc(t)}</button>`).join('')}</div>` : ''}
                    ${L.tri === 'rythme' ? `<div class="lib2-cat lib2-rythme">${MH.esc(L.libelleRythme(f) || 'Rythme pas encore connu')}</div>` : ''}
                </div>
            </a>`;
    }

    /** BIB-19 : une série telle que le tableau et l'étagère la montrent. */
    function donneesDe(f) {
        const prog = L.progressByManga[f.mangaId], d = detailDe(f), sel = L.selected.has(f.mangaId);
        return {
            id: f.mangaId, src: f.source || '', titre: d.titre, cover: MH.cover(f.cover, MH.placeholderCover(f.mangaId)),
            href: d.lire || d.fiche, lus: d.lus, total: d.total, pct: d.total ? Math.min(100, Math.round((d.lus / d.total) * 100)) : 0,
            nonLus: L.unreadCount(f), statut: L.STATUS[f.status]?.[0], teinteStatut: L.STATUS[f.status]?.[1],
            lecture: prog?.updatedAt, ajout: f.addedAt, source: d.nomSource, categorie: f.category, rythme: L.libelleRythme(f),
            epingle: !!window.UserData?.isPinned?.(f.mangaId, f.source), choix: L.selectMode ? !!sel : null,
            classes: `${L.selectMode ? ' selectable' : ''}${sel ? ' selected' : ''}${window.MHDetail?.ouverte() === f.mangaId ? ' lib2-card--ouverte' : ''}`,
        };
    }

    /** Chapitres connus d'une série : lus et à lire, ou le dernier numéro annoncé. */
    const totalDe = (f) => Math.max((L.readByManga[f.mangaId] || []).length + L.unreadCount(f), Math.round(f.lastChapter || 0));

    /** UXD-22 : ce que le panneau de détail montre avant même d'interroger la source. */
    function detailDe(f) {
        const prog = L.progressByManga[f.mangaId];
        const lus = (L.readByManga[f.mangaId] || []).length;
        const fiche = `serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || prog?.source || '')}`;
        return {
            id: f.mangaId, source: f.source || prog?.source || '', titre: L.titreLisible(f), cover: f.cover,
            statut: L.STATUS[f.status]?.[0], nomSource: MH.sourceName?.(f.source),
            lus, total: totalDe(f), fiche,
            lire: prog?.chapterId ? MH.readerHref(f.mangaId, prog.chapterId, f.source || prog.source) : '',
            libelle: prog?.chapterId ? `Reprendre ${MH.unitLabel(f.source, { short: true })} ${MH.chapNum(prog.chapter)}` : '',
        };
    }

    return { cardHTML, detailDe, donneesDe, totalDe };
};
