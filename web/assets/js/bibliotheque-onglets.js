// bibliotheque-onglets.js — les onglets Signets et Téléchargements de la bibliothèque
window.MHBiblio = window.MHBiblio || {};
window.MHBiblio.onglets = function (L) {
    'use strict';
    const MH = window.MH;

    function initTabs() {
        const panels = { library: 'tabLibrary', updates: 'tabUpdates', bookmarks: 'tabBookmarks', downloads: 'tabDownloads' };
        document.querySelectorAll('.lib2-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                // Audit A11Y-03 : aria-selected suit la classe active (l'etat n'existait
                // que visuellement - invisible pour les lecteurs d'ecran).
                document.querySelectorAll('.lib2-tab').forEach(t => {
                    t.classList.remove('active');
                    t.setAttribute('aria-selected', 'false');
                });
                tab.classList.add('active');
                tab.setAttribute('aria-selected', 'true');
                const t = tab.dataset.tab;
                Object.entries(panels).forEach(([k, id]) => {
                    const el = document.getElementById(id); if (el) el.hidden = !(k === t);
                });
                if (t === 'updates') L.rendreSorties();     // FEA-18
                if (t === 'updates') window.MHNouveautes.categories(L.favsVisibles());   // MAJ-04
                if (t === 'downloads') renderDownloads();
                if (t === 'bookmarks') renderBookmarks();
                // L'onglet est dans l'adresse : recharger ou revenir le retrouve.
                const adresse = location.pathname + location.search + (t === 'library' ? '' : '#' + t);
                if (adresse !== location.pathname + location.search + location.hash) history.replaceState(history.state, '', adresse);
            });
        });
        // Un lien vers un onglet (bibliotheque.html#updates) l'ouvre.
        if (panels[location.hash.slice(1)]) document.querySelector(`.lib2-tab[data-tab="${location.hash.slice(1)}"]`)?.click();
    }

    // ── SIGNETS (UserData) ──
    async function renderBookmarks() {
        const el = document.getElementById('bmList');
        if (!el) return;
        await window.UserData?.ready?.();
        const items = window.UserData?.getBookmarks?.() || [];
        if (!items.length) {
            MH.poserEtatVide(el, {
                signe: ['栞', 18], titre: 'Aucun signet',
                texte: 'Sur une fiche série, clique sur l’icône signet d’un chapitre pour le retrouver ici.',
            });
            return;
        }
        el.innerHTML = items.map(b => {
            // La page marquée, pas la progression : c'est elle qu'on a voulu retenir.
            const href = MH.readerHref(b.mangaId, b.chapterId, b.source, b.page);
            return `
            <div class="upd-row">
                <a class="upd-cover" href="${href}">
                    <img src="${MH.cover(b.cover, MH.placeholderCover(b.mangaId))}" alt="" loading="lazy" decoding="async">
                </a>
                <div class="upd-info">
                    <a class="upd-name upd-lien" href="${href}">${MH.esc(b.title || b.mangaId)}</a>
                    <div class="upd-meta">${MH.unitLabel(b.source, { short: true })} ${MH.esc(String(b.chapterNum || '?'))}${b.label ? ' · ' + MH.esc(b.label) : ''}${b.source ? ' · ' + MH.esc(b.source) : ''}</div>
                    ${b.note ? `<q class="bm-note">${MH.esc(b.note)}</q>` : ''}
                </div>
                <div class="upd-actions">
                    <a class="btn btn-primary btn-sm" href="${href}">Lire</a>
                    <button class="btn btn-sm upd-danger" data-bmdel="${MH.esc(b.mangaId)}" data-bmchap="${MH.esc(b.chapterId)}">Retirer</button>
                </div>
            </div>`;
        }).join('');
        el.querySelectorAll('[data-bmdel]').forEach(btn => btn.addEventListener('click', () => {
            // UX-01 : un signet retiré se remet d'un geste.
            const avant = items.find(b => String(b.mangaId) === btn.dataset.bmdel && String(b.chapterId) === btn.dataset.bmchap);
            window.UserData.removeBookmark(btn.dataset.bmdel, btn.dataset.bmchap);
            renderBookmarks();
            if (avant && MH.annuler) {
                MH.annuler('Signet retiré', { surAnnulation: () => { window.UserData.addBookmark({ ...avant }); renderBookmarks(); } });
            }
        }));
    }

    async function renderDownloads() {
        const listEl = document.getElementById('dlList');
        const storEl = document.getElementById('dlStorage');
        if (!window.Downloads) { listEl.innerHTML = '<div class="lib2-empty">Téléchargement hors-ligne non disponible sur ce navigateur.</div>'; return; }
        const groups = await window.Downloads.byManga();
        const st = await window.Downloads.storage();
        const fmtMB = b => (b / 1048576).toFixed(1) + ' Mo';
        storEl.textContent = groups.length
            ? `${groups.reduce((n, g) => n + g.chapters.length, 0)} chapitre(s) téléchargé(s) · ${fmtMB(st.usage)} utilisés`
            : '';
        if (!groups.length) {
            MH.poserEtatVide(listEl, {
                signe: ['蔵', 205], titre: 'Aucun chapitre téléchargé',
                texte: 'Ouvre un chapitre et appuie sur l’icône de téléchargement pour le lire hors-ligne.',
            });
            return;
        }
        listEl.innerHTML = groups.map(g => {
            // Lien direct vers le 1er chapitre téléchargé (lecture hors-ligne possible)
            const firstChap = [...g.chapters].sort((a, b) => (a.chapterNum || 0) - (b.chapterNum || 0))[0];
            const readHref = firstChap ? MH.readerHref(g.mangaId, firstChap.chapterId, g.source) : '#';
            return `
            <div class="upd-row">
                <a class="upd-cover" href="${readHref}">
                    <img src="${MH.cover(g.cover, MH.placeholderCover(g.mangaId))}" alt="" loading="lazy" decoding="async">
                </a>
                <div class="upd-info">
                    <a class="upd-name upd-lien" href="${readHref}">${MH.esc(g.title || g.mangaId)}</a>
                    <div class="upd-meta">${g.chapters.length} chapitre(s) · ${g.chapters.slice(0, 5).map(c => 'Ch.' + c.chapterNum).join(', ')}${g.chapters.length > 5 ? '…' : ''}</div>
                </div>
                <button class="btn btn-sm upd-danger" data-dlmanga="${MH.esc(g.mangaId)}">Supprimer</button>
            </div>`;
        }).join('');
        listEl.querySelectorAll('[data-dlmanga]').forEach(b => b.addEventListener('click', async () => {
            await window.Downloads.removeManga(b.dataset.dlmanga);
            renderDownloads();
        }));
    }

    return { initTabs };
};
