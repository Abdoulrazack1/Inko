// parametres-anilist.js — relier AniList, et y envoyer sa bibliothèque
window.MHParametres = window.MHParametres || {};
window.MHParametres.anilist = function (L) {
    'use strict';
    const MH = window.MH, API = window.API;

    // ── COMPTES LIÉS (AniList) + Musique ──
    async function bindConnections() {
        // Bouton "Ouvrir le lecteur" de musique
        document.getElementById('btnReplayTour')?.addEventListener('click', () => MH.startTour());
        document.getElementById('btnEssaiPersonne')?.addEventListener('click', () => MH.charger('assets/js/essai-personne.js').then(() => MH.essaiPersonne.ouvrir()).catch((e) => MH.toastErreur(e)));
        document.getElementById('btnDiagVoir')?.addEventListener('click', L.afficherDiagnostic);
        document.getElementById('btnLicences')?.addEventListener('click', L.afficherLicences);
        document.getElementById('btnJournalVoir')?.addEventListener('click', L.afficherJournal);
        // HUB-09 : oublier les plantages gardés (sur l'appareil, et sur le hub pour un administrateur).
        document.getElementById('btnPlantagesEffacer')?.addEventListener('click', async () => {
            window.MH.effacerPlantages?.();
            if (window.API?.user?.role === 'admin') { try { await window.API.effacerPlantagesHub(); } catch (e) { MH.err('plantages', e); } }
            MH.toast('Plantages effacés');
            const zone = document.getElementById('diagSortie');
            if (zone && !zone.hidden) { await window.MHRubriques.ouvrir('aide'); zone.textContent = await window.MH.diagnostic.construire(); }
        });
        document.getElementById('btnDiagCopier')?.addEventListener('click', async () => { await window.MHRubriques.ouvrir('aide'); window.MH.diagnostic.copier({ zone: document.getElementById('diagSortie'), bouton: document.getElementById('btnDiagVoir') }); });

    // ── Vider le cache ──
    // Après une mise à jour, la fenêtre desktop (ou la PWA) peut rester sur
    // d'anciens fichiers en cache et afficher un écran figé/incohérent. Ce
    // bouton remet l'app à neuf SANS toucher aux données : on préserve la
    // session, les réglages et le cache hors-ligne des chapitres téléchargés.
    (function () {
        const btn = document.getElementById('btnClearCache');
        const st  = document.getElementById('cacheStatus');
        if (!btn) return;
        btn.addEventListener('click', async () => {
            const ok = await MH.confirm(
                "L’app va se recharger à neuf. Ton compte, ta bibliothèque, ta progression et tes chapitres téléchargés hors-ligne sont conservés.",
                { title: 'Vider le cache ?', okText: 'Vider le cache' }
            );
            if (!ok) return;
            btn.disabled = true;
            const before = st.textContent;
            st.textContent = 'Nettoyage en cours…';
            try {
                let n = 0;
                if ('caches' in window) {
                    for (const k of await caches.keys()) {
                        // 'inko-offline' = chapitres téléchargés par l'utilisateur : on n'y touche pas
                        if (k === 'inko-offline') continue;
                        if (await caches.delete(k)) n++;
                    }
                }
                // Force le service worker à repartir sur la version courante
                if ('serviceWorker' in navigator) {
                    const regs = await navigator.serviceWorker.getRegistrations();
                    await Promise.all(regs.map(r => r.update().catch(() => r.unregister())));
                }
                st.textContent = 'Rechargement…';
                MH.toast('Copies de l’app effacées');
                setTimeout(() => location.reload(), 900);
            } catch (e) {
                window.MH?.err?.('parametres.js', e);
                st.textContent = before;
                btn.disabled = false;
                MH.toast('Les fichiers gardés n’ont pas pu être effacés. Ferme les autres onglets d’Inko, puis réessaie.', 5200);
            }
        });
    })();

    // ── Carte Application : version + mises à jour ──
    (async function () {
        const vEl = document.getElementById('appVersion');
        const st = document.getElementById('appUpdateStatus');
        const btnDl = document.getElementById('btnDownloadUpdate');
        const btnCk = document.getElementById('btnCheckUpdate');
        if (!vEl) return;
        async function check(manual) {
            try {
                if (manual) { btnCk.disabled = true; st.textContent = 'Vérification…'; }
                // Appuyer sur le bouton, c'est demander une réponse
                // FRAÎCHE : on court-circuite le cache de six heures. Le
                // chargement de page, lui, s'en contente.
                const r = await MH.appUpdates.check({ forcer: !!manual });
                vEl.textContent = r.current ? 'v' + r.current : '(développement)';
                // Seulement dans l'application installée (DSK-02).
                const avant = document.getElementById('rangVersionPrecedente');
                if (avant) avant.hidden = !r.current;
                const rang = document.getElementById('rangEssais');
                if (rang) { rang.hidden = !r.current; document.getElementById('tglEssais').classList.toggle('on', MH.appUpdates.essais()); }
                if (r.hasUpdate) {
                    st.textContent = (r.essai ? 'Version d’essai disponible : v' : 'Nouvelle version disponible : v') + r.latest
                        + (r.echec ? ' (relevé daté)' : '');
                    btnDl.hidden = false;
                    if (r.paquet) btnDl.textContent = 'Voir le téléchargement';
                } else if (!r.current) {
                    st.textContent = 'Version de développement — mises à jour non applicables.';
                    btnDl.hidden = true;
                } else if (r.echec) {
                    // Ne PAS dire « tu as la dernière version ».
                    //
                    // C'est ce que cette page affichait dès que GitHub ne
                    // répondait pas : `hasUpdate` valait `false`, et rien ne
                    // distinguait « vérifié, rien de neuf » de « je n'ai pas
                    // pu regarder ». Un utilisateur repartait rassuré sur une
                    // vérification qui n'avait pas eu lieu.
                    st.textContent = 'Vérification impossible : ' + r.echec;
                    btnDl.hidden = !r.latest;
                } else {
                    st.textContent = 'Tu as la dernière version';
                    btnDl.hidden = true;
                }
            } catch (e) { st.textContent = 'Vérification impossible (hors-ligne ?)'; }
            finally { btnCk.disabled = false; }
        }
        btnCk?.addEventListener('click', () => check(true));
        btnDl?.addEventListener('click', () => MH.appUpdates.install());
        document.getElementById('tglEssais')?.addEventListener('click', (e) => {
            e.currentTarget.classList.toggle('on', MH.appUpdates.essais(!MH.appUpdates.essais()));
            check(true);
        });
        const btnAvant = document.getElementById('btnVersionPrecedente');
        btnAvant?.addEventListener('click', async () => {
            btnAvant.disabled = true;
            try { await MH.appUpdates.revenir(); } finally { btnAvant.disabled = false; }
        });
        check(false);
    })();

    document.getElementById('btnOpenMusic')?.addEventListener('click', () => {
            if (window.MH?.openMusic) MH.openMusic();
            
        });

        // Composant unifié + ligne de synchro AniList contextuelle
        const el = document.getElementById('settingsConnections');
        if (el && MH.renderConnections) await MH.renderConnections(el, { onChange: renderAniListSyncRow });
        renderAniListSyncRow();
    }

    // Bouton "Synchroniser ma bibliothèque" visible uniquement si AniList est lié
    function renderAniListSyncRow() {
        const row = document.getElementById('anilistSyncRow');
        if (!row) return;
        if (window.AniList && AniList.isLinked()) {
            row.innerHTML = '';
            const sync = document.createElement('button');
            sync.className = 'btn btn-secondary btn-sm';
            sync.innerHTML = MH.html`${MH.brut(MH.icon('refresh', 16))}<span>Synchroniser ma bibliothèque vers AniList</span>`;
            sync.addEventListener('click', () => syncLibraryToAniList(sync));
            row.appendChild(sync);
        } else {
            row.innerHTML = '';
        }
    }

    // Pousse la progression de la bibliothèque vers AniList (best-effort)
    // Synchro complète vers AniList — version robuste.
    // AniList limite à ~30 requêtes/min : on ESPACE les écritures (2,1 s) et on
    // ATTEND Retry-After en cas de 429 au lieu d'échouer en silence (avant, la
    // synchro « se bloquait » vers 8 œuvres : toutes les suivantes étaient des
    // 429 avalés par un catch muet).
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    async function syncLibraryToAniList(btn) {
        if (!API.isLoggedIn()) { L.toast('Connecte-toi à Inko'); return; }
        btn.disabled = true; const orig = btn.textContent;
        try {
            const [favs, prog] = await Promise.all([API.me.favorites(), API.me.progress()]);
            // TOUTE la bibliothèque est poussée vers AniList : chaque œuvre sans
            // statut explicite est marquée « planned » (À lire / Planning) pour
            // qu'elle apparaisse quand même sur AniList. Avant, seules les œuvres
            // avec progression OU statut partaient (→ la plupart étaient ignorées).
            const targets = favs.map(f => {
                const p = prog[f.mangaId];
                const opts = { status: f.status || 'planned' };
                if (p?.chapter) opts.progress = Math.floor(p.chapter);
                return { f, opts };
            });

            let ok = 0, notFound = 0, failed = 0;
            for (let i = 0; i < targets.length; i++) {
                const { f, opts } = targets[i];
                btn.textContent = `Sync… ${i + 1}/${targets.length}`;
                let attempt = 0;
                while (attempt < 2) {
                    attempt++;
                    try {
                        const mid = await AniList.mediaId(f.title);
                        if (!mid) { notFound++; break; }
                        await AniList.syncEntry(mid, opts);
                        ok++; break;
                    } catch (e) {
                        if (e.status === 429 && attempt < 2) {
                            const waitS = Math.min(120, e.retryAfter || 60);
                            btn.textContent = `Limite AniList — pause ${waitS}s…`;
                            await sleep(waitS * 1000);
                        } else { failed++; break; }
                    }
                }
                await sleep(2100);   // ~28 écritures/min, sous la limite AniList
            }
            const bits = [`${ok} synchronisée(s) sur ${targets.length}`];
            if (notFound) bits.push(`${notFound} introuvable(s) sur AniList`);
            if (failed)   bits.push(`${failed} échec(s)`);
            L.toast(bits.join(' · '));
        } catch (e) { MH.toastErreur(e); }
        finally { btn.disabled = false; btn.textContent = orig; }
    }

    return { bindConnections };
};
