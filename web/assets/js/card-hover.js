// ============================================================
// card-hover.js — Aperçu riche au survol d'une card manga
// ============================================================
// Au survol d'une `.manga-card[data-manga-id]`, affiche une infobulle
// flottante avec couverture, titre, auteur, statut, genres et synopsis.
// Les détails sont chargés à la volée (API.mangas.get) puis mis en cache.
// Désactivé sur écrans tactiles.
// ============================================================
(function () {
    'use strict';

    // Pas de hover sur tactile
    if (window.matchMedia && window.matchMedia('(hover: none)').matches) return;

    const detailCache = new Map();   // id → manga
    let tip, currentId, showTimer, hideTimer;

    // Sélecteur unique des cartes reconnues (audit C4 : centralisé pour que
    // les 4 variantes + les listeners clavier restent synchronisés).
    const CARD_SEL = '.manga-card[data-manga-id], .lib2-card[data-manga-id], .trending-card[data-manga-id], .top-manga-item[data-manga-id]';

    function ensureTip() {
        if (tip) return tip;
        tip = document.createElement('div');
        tip.id = 'card-hover-tip';
        // Audit C2 : sémantique ARIA — la tooltip est annoncée par les
        // lecteurs d'écran via aria-describedby posé sur la carte active.
        tip.setAttribute('role', 'tooltip');
        tip.className = 'survol';
        document.body.appendChild(tip);
        // Garde la tooltip ouverte si on la survole
        tip.addEventListener('mouseenter', () => { clearTimeout(hideTimer); });
        tip.addEventListener('mouseleave', hide);
        return tip;
    }

    const STATUTS = { ongoing: 'En cours', completed: 'Terminé', hiatus: 'En pause', cancelled: 'Annulé' };

    function renderLoading(card) {
        const t = ensureTip();
        const title = card.querySelector('.manga-card-title, .lib2-title, .trending-title, .top-title')?.textContent?.trim() || '';
        t.innerHTML = `
            <div class="survol-tete">
                <div class="survol-texte">
                    <b>${esc(title)}</b>
                    <span class="survol-faits"><span class="spinner-inline petit"></span> Chargement…</span>
                </div>
            </div>`;
    }

    function renderManga(m) {
        const t = ensureTip();
        const statut = STATUTS[m.status] || m.status || '';
        const desc = (m.description || '').slice(0, 260);
        t.innerHTML = `
            <div class="survol-tete">
                <img src="${MH.cover(m.cover, m.coverThumb)}" alt="" data-repli="masquer">
                <div class="survol-texte">
                    <b>${esc(m.title)}</b>
                    ${m.author ? `<span>${esc(m.author)}</span>` : ''}
                    <span class="survol-faits">
                        ${statut ? `<span class="survol-statut mc-status mc-${esc(m.status)}">${esc(statut)}</span>` : ''}
                        ${m.year ? `<span>${esc(m.year)}</span>` : ''}
                        ${m.lastChapter ? `<span>${esc(m.lastChapter)} chapitre${m.lastChapter > 1 ? 's' : ''}</span>` : ''}
                    </span>
                    <span class="survol-genres">${(m.tags || []).slice(0, 4).map(g => `<i>${esc(window.MHGenres?.nom(g) || g)}</i>`).join('')}</span>
                </div>
            </div>
            ${desc ? `<p>${esc(desc)}${m.description.length > 260 ? '…' : ''}</p>` : ''}
        `;
    }

    function position(card) {
        if (!tip) return;
        const r = card.getBoundingClientRect();
        const tw = tip.offsetWidth || 340, th = tip.offsetHeight || 220;
        let left = r.right + 10;
        if (left + tw > window.innerWidth - 8) left = r.left - tw - 10;   // bascule à gauche
        if (left < 8) left = Math.max(8, (window.innerWidth - tw) / 2);
        let top = r.top + r.height / 2 - th / 2;
        top = Math.max(8, Math.min(top, window.innerHeight - th - 8));
        tip.style.left = left + 'px';
        tip.style.top  = top + 'px';
    }

    function show() { tip?.classList.add('vu'); }
    function hide() {
        clearTimeout(showTimer);
        hideTimer = setTimeout(() => {
            tip?.classList.remove('vu');
            currentId = null;
        }, 120);
    }

    async function onEnter(card) {
        const id = card.dataset.mangaId;
        // Une couverture voilée ne se dévoile pas au survol.
        if (!id || card.querySelector('a[data-nsfw]')) return;
        clearTimeout(hideTimer);
        clearTimeout(showTimer);
        showTimer = setTimeout(async () => {
            // Pendant un choix (sélection, rectangle, menu du clic droit), l'aperçu cacherait ce qu'on vise.
            if (window.MHSelection?.actif() || document.querySelector('.mh-contexte, .mh-trace')) return;
            currentId = id;
            renderLoading(card);
            position(card);
            show();
            let m = detailCache.get(id);
            if (!m) {
                try {
                    const noms = window.MH.charger('assets/js/genres.js').catch(() => {});   // les genres en français
                    m = await window.API.mangas.get(id);
                    await noms;
                    // Borne le cache (optimisation mémoire) : le survol de
                    // centaines de cartes ne doit pas faire grossir la Map sans fin.
                    if (detailCache.size >= 200) detailCache.delete(detailCache.keys().next().value);
                    detailCache.set(id, m);
                }
                catch (e) { m = null; }
            }
            if (currentId !== id) return;   // l'utilisateur est passé à une autre card
            if (m) { renderManga(m); position(card); }
        }, 320);
    }

    // Audit SEC-01 : délègue à MH.esc (échappe aussi " et '), avec repli complet.
    const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    function esc(s) {
        if (window.MH && window.MH.esc) return window.MH.esc(s);
        return (s == null ? '' : String(s)).replace(/[&<>"']/g, c => ESC_MAP[c]);
    }

    // Délégation : couvre toutes les cards présentes et futures
    document.addEventListener('mouseover', e => {
        const card = e.target.closest(CARD_SEL);
        if (card && card.dataset.mangaId !== currentId) onEnter(card);
    });
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('mouseout', e => {
        const card = e.target.closest('.manga-card, .lib2-card, .trending-card, .top-manga-item');
        const to = e.relatedTarget;
        if (card && (!to || (!card.contains(to) && to !== tip && !(tip && tip.contains(to))))) hide();
    });
    // Audit C1 : équivalents clavier — un utilisateur qui navigue les cartes
    // au Tab obtient le même aperçu riche qu'à la souris. focusin/focusout
    // remontent (contrairement à focus/blur), compatibles avec la délégation.
    document.addEventListener('focusin', e => {
        const card = e.target.closest(CARD_SEL);
        if (!card) return;
        card.setAttribute('aria-describedby', 'card-hover-tip');   // audit C2
        if (card.dataset.mangaId !== currentId) onEnter(card);
    });
    document.addEventListener('focusout', e => {
        const card = e.target.closest(CARD_SEL);
        if (!card) return;
        card.removeAttribute('aria-describedby');
        const to = e.relatedTarget;
        if (!to || (!card.contains(to) && to !== tip && !(tip && tip.contains(to)))) hide();
    });
    // Échap ferme l'aperçu (attendu du pattern tooltip WAI-ARIA)
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && tip?.classList.contains('vu')) hide();
    });
    window.addEventListener('scroll', () => { if (tip?.classList.contains('vu')) hide(); }, { passive: true });
})();
