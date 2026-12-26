// bibliotheque-maj.js — chercher les nouveaux chapitres depuis la bibliothèque, et prévenir
window.MHBiblio = window.MHBiblio || {};
window.MHBiblio.maj = function (L) {
    'use strict';
    const MH = window.MH, API = window.API;

    // Vérification automatique des nouveaux chapitres (au plus une fois / 6 h)
    async function maybeAutoCheck() {
        if (!L.favs.length) return;
        const KEY = 'inko_lib_lastcheck';
        let last = 0; try { last = +localStorage.getItem(KEY) || 0; } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
        if (Date.now() - last < 6 * 3600 * 1000) return;
        // En silence (audit UPD-09) : personne n'a rien demandé, aucun texte ne
        // doit surgir ni se disputer la barre avec une vérification lancée au clic.
        try {
            const data = await fetchUpdates();
            L.render();
            try { localStorage.setItem(KEY, String(Date.now())); } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
            const nouveaux = (data.updates || []).filter(u => u.hasNew).length;
            if (nouveaux) MH.toast?.(`${nouveaux} série(s) avec de nouveaux chapitres`);
        } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
    }

    // ── Mise à jour des chapitres depuis l'onglet Bibliothèque (§15) ──
    // scope 'active' (défaut) ignore Terminé/Abandonné ; 'all' revérifie tout.
    // Avancement visible : « Vérification… 142 / 491 » + barre fine.
    function afficherAvancement(el, { faits, total }) {
        if (!el) return;
        const pct = total ? Math.round(faits / total * 100) : 0;
        el.innerHTML = `<span class="spinner-inline petit"></span>
            Vérification… ${total ? `<strong>${faits}</strong> / ${total}` : ''}
            <span class="lib-scan-bar" aria-hidden="true"><span style="--part:${pct}%"></span></span>
            <button type="button" class="lib-scan-stop" data-scan-stop>Arrêter</button>`;
    }

    async function fetchUpdates(scope, { force = false, statusEl = null, onProgress = null } = {}) {
        const data = await API.me.scanUpdates({
            lang: window.Storage?.getPref('readingLang') || 'fr,en',
            scope: scope || (includeFinished() ? 'all' : 'active'),
            force,
        }, onProgress || ((p) => afficherAvancement(statusEl, p)));
        (data.updates || []).forEach(u => {
            L.updatesByManga[u.mangaId] = { unreadCount: u.unreadCount, latest: u.latest, hasNew: u.hasNew };
            const f = L.favs.find(x => x.mangaId === u.mangaId);
            if (f && u.latest) f.lastChapter = u.latest.chapter;
        });
        // Badge de navigation : nombre de séries avec des chapitres non lus
        const newCount = (data.updates || []).filter(u => u.unreadCount > 0).length;
        try { localStorage.setItem('inko_lib_newcount', String(newCount)); } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
        window.MH?.updateLibBadge?.();
        maybeNotify(data.updates || []);
        return data;
    }

    // ── Notifications navigateur pour nouveaux chapitres ──
    function notifyEnabled() {
        try { return window.Storage?.getPref?.('notifyNewChapters') === true; } catch (e) { return false; }
    }
    function maybeNotify(updates) {
        if (!notifyEnabled() || !('Notification' in window) || Notification.permission !== 'granted') return;
        let notified = {};
        try { notified = JSON.parse(localStorage.getItem('inko_notified') || '{}'); } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
        // CPT-10 : une série cachée ne s'annonce pas, même montrée.
        const cachee = (u) => MH.cachees?.discrete(L.favs.find(f => f.mangaId === u.mangaId));
        const fresh = updates.filter(u => u.hasNew && u.latest && notified[u.mangaId] !== u.latest.id && !cachee(u)).slice(0, 5);
        fresh.forEach(u => {
            try {
                const n = new Notification('Inko — nouveau chapitre', {
                    body: `${u.title} · Ch. ${u.latest.chapter}`,
                    icon: u.cover || '/assets/img/icon.svg', tag: 'inko-' + u.mangaId,
                });
                n.onclick = () => { window.focus(); window.location.href = MH.readerHref(u.mangaId, u.latest.id, u.source); };
            } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
            notified[u.mangaId] = u.latest.id;
        });
        try { localStorage.setItem('inko_notified', JSON.stringify(notified)); } catch (e) { window.MH?.err?.('bibliotheque.js', e); }
    }
    function wireNotifyButton() {
        const btn = document.getElementById('btnNotify');
        if (!btn) return;
        const supported = 'Notification' in window;
        const bell = MH.icon('bell', 14);
        const paint = () => {
            btn.classList.add('ic-btn');
            if (!supported) { btn.innerHTML = bell + 'Indisponible'; btn.disabled = true; return; }
            const on = notifyEnabled() && Notification.permission === 'granted';
            btn.innerHTML = bell + (on ? 'Notifications activées' : 'Activer les notifications');
            btn.classList.toggle('btn-primary', on);
            btn.classList.toggle('btn-secondary', !on);
        };
        paint();
        btn.addEventListener('click', async () => {
            if (!supported) return;
            if (notifyEnabled() && Notification.permission === 'granted') {
                window.Storage?.setPref?.('notifyNewChapters', false);
                MH.toast?.('Notifications désactivées');
                paint(); return;
            }
            let perm = Notification.permission;
            if (perm !== 'granted') { try { perm = await Notification.requestPermission(); } catch (e) { window.MH?.err?.('bibliotheque.js', e); } }
            if (perm === 'granted') {
                window.Storage?.setPref?.('notifyNewChapters', true);
                MH.toast?.('Notifications activées — tu seras prévenu des nouveaux chapitres');
            } else {
                MH.toast?.('Autorisation refusée par le navigateur');
            }
            paint();
        });
    }
    // Résumé en-tête : nombre de séries + chapitres non lus
    function renderSummary() {
        const el = document.getElementById('libSummary');
        if (!el) return;
        const totalUnread = L.favs.reduce((n, f) => n + L.unreadCount(f), 0);
        const n = L.favs.length;
        const aVerifier = L.favs.filter(L.nonVerifiee).length;
        el.textContent = `${n} série${n > 1 ? 's' : ''}`
            + (totalUnread > 0 ? ` · ${totalUnread.toLocaleString((typeof MH !== 'undefined' && MH.locale ? MH.locale() : 'fr-FR'))} chapitre${totalUnread > 1 ? 's' : ''} non lu${totalUnread > 1 ? 's' : ''}` : '')
            + (aVerifier ? ` · ${aVerifier} jamais vérifiée${aVerifier > 1 ? 's' : ''}` : (totalUnread ? '' : ' · à jour'));
    }

    // ── « Vérifier les chapitres » (audit UPD-03 à UPD-06) ──
    // Le retour est immédiat et vit DANS le bouton : plus rien ne surgit dans
    // la barre pour pousser la page (208 px de décalage mesurés). Le résultat
    // dit aussi ce qui n'a PAS pu être vérifié, au lieu d'annoncer « à jour »
    // quand un quart des sources ne répond pas.
    function wireLibRefresh() {
        const btn = document.getElementById('btnLibRefresh');
        const status = document.getElementById('libRefreshStatus');
        if (!btn) return;
        const texte = btn.querySelector('.lib-maj-texte');
        const repos = texte ? texte.textContent : '';
        const dire = (t) => { if (texte) texte.textContent = t; };
        btn.addEventListener('click', async () => {
            if (btn.classList.contains('en-cours')) return;
            btn.classList.add('en-cours');
            btn.setAttribute('aria-busy', 'true');
            btn.disabled = true;
            dire('Vérification…');
            if (status) status.textContent = '';
            try {
                const data = await fetchUpdates(undefined, {
                    force: true,
                    onProgress: ({ faits, total }) => { if (total) dire(`${faits} / ${total}`); },
                });
                const ups = data.updates || [];
                const totalNew = ups.reduce((n, u) => n + (u.hasNew ? 1 : 0), 0);
                const totalUnread = ups.reduce((n, u) => n + (u.unreadCount || 0), 0);
                const echecs = (data.failures || []).length;
                L.render();
                const heure = new Date().toLocaleTimeString((typeof MH !== 'undefined' && MH.locale ? MH.locale() : 'fr-FR'), { hour: '2-digit', minute: '2-digit' });
                if (status) status.textContent = echecs ? `Vérifié à ${heure} · ${echecs} injoignable(s)` : `Vérifié à ${heure}`;
                const bilan = totalNew ? `${totalNew} série(s) avec de nouveaux chapitres`
                    : (totalUnread ? `${totalUnread} chapitre(s) non lu(s)` : (echecs ? 'Aucun nouveau chapitre trouvé' : 'Bibliothèque à jour'));
                MH.toast(echecs ? `${bilan} — ${echecs} série(s) injoignable(s)` : bilan);
            } catch (e) {
                MH.toastErreur(e);
            } finally {
                btn.classList.remove('en-cours');
                btn.removeAttribute('aria-busy');
                btn.disabled = false;
                dire(repos);
            }
        });
    }

    // Case « Inclure terminé/abandonné » (§15.4-1) — persistée
    function includeFinished() {
        try { return localStorage.getItem('inko_upd_all') === '1'; } catch (e) { return false; }
    }

    // ── MISES À JOUR ──
    function bindUpdates() {
        const btn = document.getElementById('btnCheckUpdates');
        const status = document.getElementById('updStatus');
        const listEl = document.getElementById('updList');

        // Injecte la case à cocher à côté du bouton (évite de toucher au HTML)
        if (btn && !document.getElementById('updScopeAll')) {
            const label = document.createElement('label');
            label.className = 'upd-tout';
            label.innerHTML = `<input type="checkbox" id="updScopeAll" ${includeFinished() ? 'checked' : ''}> Inclure terminé/abandonné`;
            btn.after(label);
            label.querySelector('input').addEventListener('change', (e) => {
                try { localStorage.setItem('inko_upd_all', e.target.checked ? '1' : '0'); } catch (er) { window.MH?.err?.('bibliotheque.js', er); }
            });
        }

        btn.addEventListener('click', async () => {
            btn.disabled = true;
            status.innerHTML = '<span class="spinner-inline petit"></span> Vérification en cours…';
            listEl.innerHTML = '';
            try {
                const data = await fetchUpdates(undefined, { force: true, statusEl: status });
                const ups = data.updates || [];
                const fails = data.failures || [];
                status.textContent = `${data.scanned ?? ups.length} vérifiée(s)`
                    + (data.skipped ? ` · ${data.skipped} ignorée(s) (terminé/abandonné)` : '')
                    // Le dire : « 412 vérifiées » après une interruption, sans
                    // expliquer pourquoi c'est allé si vite, ressemble à un scan
                    // bâclé.
                    + (data.repris ? ` · ${data.repris} reprise(s) du scan interrompu` : '')
                    + ` · ${ups.filter(u => u.unreadCount > 0).length} avec du non-lu`
                    + (fails.length ? ` · ${fails.length} échec(s)` : '');
                L.render(); // rafraîchit aussi les badges de l'onglet Bibliothèque
                // Les sorties découvertes par la vérification entrent dans la chronologie.
                ups.forEach(u => {
                    const f = L.favs.find(x => x.mangaId === u.mangaId);
                    if (f && u.latest?.publishedAt) { f.latestAt = u.latest.publishedAt; f.lastChapter = u.latest.chapter; }
                });
                L.rendreSorties();

                if (!ups.length && !fails.length) {
                    MH.poserEtatVide(listEl, {
                        signe: ['待', 45],
                        titre: 'Aucune série suivie',
                        texte: 'Les mises à jour se calculent à partir de tes favoris — ajoutes-en un pour voir apparaître ses nouveaux chapitres ici.',
                        actions: [{ libelle: 'Découvrir le catalogue', href: 'catalogue.html' }],
                    });
                    return;
                }
                // §15.4-2 : les échecs de vérification sont visibles, plus jamais muets
                const failsHtml = fails.map(f => `
                    <div class="upd-row upd-row--hanko">
                        <a class="upd-cover" href="serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || '')}">
                            <img src="${MH.cover(f.cover, MH.placeholderCover(f.mangaId))}" alt="" loading="lazy" decoding="async">
                        </a>
                        <div class="upd-info">
                            <div class="upd-name upd-lien">${MH.esc(f.title)} <span class="upd-echec">Échec</span></div>
                            <div class="upd-meta upd-meta--echec">${MH.esc(f.error || 'Vérification impossible')}</div>
                        </div>
                    </div>`).join('');
                listEl.innerHTML = failsHtml + ups.map(u => {
                    const src = encodeURIComponent(u.source || '');
                    return `
                    <div class="upd-row">
                        <a class="upd-cover" href="serie.html?id=${encodeURIComponent(u.mangaId)}&source=${src}">
                            <img src="${MH.cover(u.cover, MH.placeholderCover(u.mangaId))}" alt="" loading="lazy" decoding="async">
                        </a>
                        <div class="upd-info">
                            <div class="upd-name upd-lien">${MH.esc(u.title)} ${u.hasNew ? '<span class="upd-new">Nouveau</span>' : ''}${u.retour ? ` <span class="upd-retour">De retour après ${Math.max(2, Math.round(u.retour.jours / 30))} mois</span>` : ''}</div>
                            <div class="upd-meta">
                                ${u.latest ? `Dernier : Ch. ${u.latest.chapter}` : ''}
                                ${u.unreadCount > 0 ? ` · <strong class="upd-nonlus">${u.unreadCount} non lu(s)</strong>` : ' · à jour'}
                            </div>
                        </div>
                        <div class="upd-actions">
                            ${u.unreadCount > 0 ? `<button class="btn btn-secondary btn-sm" data-markread="${encodeURIComponent(u.mangaId)}" data-src="${MH.esc(src)}" title="Marquer toute la série comme lue">Tout lu</button>` : ''}
                            ${u.latest ? `<a class="btn btn-primary btn-sm" href="${MH.readerHref(u.mangaId, u.latest.id, u.source || decodeURIComponent(src))}">Lire</a>` : ''}
                        </div>
                    </div>`;
                }).join('');
                listEl.querySelectorAll('[data-markread]').forEach(b => b.addEventListener('click', async () => {
                    const mangaId = decodeURIComponent(b.dataset.markread);
                    const source = decodeURIComponent(b.dataset.src || '');
                    b.disabled = true; b.textContent = '…';
                    try {
                        const r = await window.MHNouveautes.marquer([{ mangaId, source }]);
                        if (r.echecs.length) throw new Error('La source ne répond pas.');
                        const avant = L.updatesByManga[mangaId];
                        L.updatesByManga[mangaId] = { unreadCount: 0, latest: avant?.latest, hasNew: false };
                        if (r.total) {
                            MH.annuler(`${r.total} chapitre(s) marqué(s) comme lus.`, {
                                surAnnulation: async () => {
                                    await r.annuler();
                                    L.updatesByManga[mangaId] = avant;
                                    MH.toast?.(`${r.total} chapitre(s) remis en non-lus`);
                                    L.render();
                                },
                            });
                        } else {
                            MH.toast('Série marquée comme lue');
                        }
                        L.render(); // rafraîchit les badges de l'onglet Bibliothèque
                        const row = b.closest('.upd-row');
                        if (row) {
                            const meta = row.querySelector('.upd-meta');
                            const lc = L.updatesByManga[mangaId]?.latest;
                            if (meta) meta.innerHTML = (lc ? `Dernier : Ch. ${lc.chapter}` : '') + ' · à jour';
                            row.querySelector('.upd-new')?.remove();
                            b.remove();
                        }
                    } catch (e) { MH.toastErreur(e); b.disabled = false; b.textContent = 'Tout lu'; }
                }));
            } catch (e) {
                status.textContent = '';
                MH.poserEtatErreur(listEl, e, { onRetry: () => btn.click() });
            } finally {
                btn.disabled = false;
            }
        });
    }

    return { bindUpdates, maybeAutoCheck, renderSummary, wireLibRefresh, wireNotifyButton };
};
