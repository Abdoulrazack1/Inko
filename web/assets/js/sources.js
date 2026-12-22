// sources.js — Liste / activation des extensions
(function () {
    'use strict';

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('sources');
        // La santé des sources et les boutons d'admin demandent la session,
        // qui peut s'ouvrir juste après le chargement (connexion automatique).
        if (!API.isLoggedIn()) { try { await API.ready; } catch (e) { /* sans compte */ } }
        await render();
        wireUpdates();
    });

    // ── Mises à jour des extensions (modèle Mihon) ──
    function wireUpdates() {
        const btn = document.getElementById('btnCheckExt');
        const allBtn = document.getElementById('btnUpdateAll');
        const status = document.getElementById('extStatus');
        const box = document.getElementById('extUpdates');
        if (!btn) return;

        // Installer/mettre à jour une extension écrit un .js exécuté côté serveur pour
        // toute l'instance : réservé aux admins (audit §7.3, route /extensions/update).
        const isAdmin = API.user?.role === 'admin';
        if (!isAdmin) {
            btn.style.display = 'none';
            allBtn.style.display = 'none';
            if (status) status.textContent = 'La gestion des extensions est réservée aux administrateurs.';
            return;
        }

        async function check() {
            btn.disabled = true;
            status.innerHTML = '<span class="spinner-inline" style="width:12px;height:12px;border-width:1px"></span> Recherche de mises à jour…';
            box.innerHTML = ''; allBtn.style.display = 'none';
            try {
                const data = await API.sources.checkUpdates();
                const ups = (data.installed || []).filter(x => x.hasUpdate);
                const news = data.available || [];
                // SRC-02 : un dépôt muet ou dont la clé a changé se signale.
                window.MHDepots?.erreurs(data.depotsEnErreur || []);
                if (!ups.length && !news.length) {
                    status.textContent = `Toutes les extensions sont à jour ✓ (source : ${data.source === 'github' ? 'dépôt' : 'local'})`;
                    return;
                }
                status.textContent = `${ups.length} mise(s) à jour · ${news.length} nouvelle(s) source(s)`;
                allBtn.style.display = '';
                box.innerHTML = [...ups, ...news.map(n => ({ ...n, current: '—', name: n.name || n.id, isNew: true }))].map(u => `
                    <div class="source-card" style="padding:12px 16px">
                        <div class="source-meta">
                            <div class="source-name">${MH.esc(u.name || u.id)} ${u.isNew ? '<span class="source-type-badge" style="background:#15803d">NOUVEAU</span>' : ''}</div>
                            ${MH.html`${origineDepot(u.depot)}`}
                            <div class="source-desc">${u.isNew ? `Nouvelle source disponible · v${u.latest}` : `v${u.current} → <strong style="color:var(--accent-text, var(--orange))">v${u.latest}</strong>`}</div>
                            ${notesVersion(u.notes)}
                            ${empreinteLigne(u.empreinte, u.depot)}
                        </div>
                        <div class="source-actions">
                            <button class="btn btn-secondary btn-sm" data-upd="${MH.esc(u.id)}" ${u.empreinte ? '' : 'disabled title="Aucune empreinte publiée : l’installation serait refusée"'}>${u.isNew ? 'Installer' : 'Mettre à jour'}</button>
                        </div>
                    </div>`).join('');
                box.querySelectorAll('[data-upd]').forEach(b => b.addEventListener('click', () => doUpdate([b.dataset.upd], b)));
            } catch (e) {
                const m = MH.messageErreur(e);   // le bouton de recherche, juste à côté, relance
                status.textContent = m.titre;
            } finally { btn.disabled = false; }
        }

        // Ce qui change, AVANT d'installer : les notes de chaque version à venir.
        function notesVersion(notes) {
            if (!notes || !notes.length) return '<div class="maj-notes maj-notes-vide">Pas de notes publiées pour cette version.</div>';
            return `<details class="maj-notes"><summary>Ce qui change</summary>${notes.map(n => `
                <div class="maj-version"><strong>v${MH.esc(n.version)}</strong>${n.date ? ` · ${MH.esc(MH.date(n.date))}` : ''}
                <ul>${n.notes.map(x => `<li>${MH.esc(x)}</li>`).join('')}</ul></div>`).join('')}</details>`;
        }
        // Et ce qui sera vérifié : le code téléchargé doit avoir exactement
        // cette empreinte, sinon il est rejeté (SEC-07).
        function empreinteLigne(h, depot) {
            if (depot) return '<div class="maj-empreinte">Empreinte et signature du dépôt vérifiées à l’installation.</div>';
            return h
                ? `<div class="maj-empreinte" title="SHA-256 complet : ${MH.esc(h)}">Empreinte vérifiée à l’installation : <code>${MH.esc(h.slice(0, 12))}…</code></div>`
                : '<div class="maj-empreinte maj-empreinte-absente">Aucune empreinte publiée : installation impossible tant qu’elle manque.</div>';
        }

        async function doUpdate(ids, btnEl) {
            if (!API.isLoggedIn()) { MH.toast?.('Connecte-toi pour installer des mises à jour'); return; }
            if (btnEl) { btnEl.disabled = true; btnEl.textContent = '…'; }
            else { allBtn.disabled = true; allBtn.textContent = 'Installation…'; }
            try {
                const r = await API.sources.update(ids);
                const n = (r.updated || []).length;
                const verifiees = Object.values(r.verifiees || {}).filter(Boolean).length;
                MH.toast?.(`${n} extension(s) mise(s) à jour` + (n ? ` — empreinte vérifiée pour ${verifiees}` : '')
                    + ((r.failed || []).length ? ` · ${(r.failed || []).length} refusée(s) : ${(r.failed || [])[0].error}` : ''), 5000);
                await render();      // recharge la liste (nouvelles versions)
                await check();       // rafraîchit l'état des MAJ
            } catch (e) { MH.toast?.('Erreur : ' + e.message); }
            finally { if (allBtn) { allBtn.disabled = false; allBtn.textContent = 'Mettre à jour les extensions'; } }
        }

        btn.addEventListener('click', check);
        allBtn.addEventListener('click', () => doUpdate(null, null));
        check();   // recherche automatique des mises à jour au chargement

        // Les extensions ne s'installent plus par URL : elles sont publiées
        // uniquement via les nouvelles versions de l'app (logique release-only).
    }

    // SRC-02 : d'où vient une extension tierce.
    function origineDepot(d) {
        if (!d) return '';
        return d.retire
            ? MH.html`<div class="source-depot source-depot-retire">Vient d’un dépôt retiré : plus de mises à jour.</div>`
            : MH.html`<div class="source-depot">Dépôt : ${d.nom || d.url}</div>`;
    }

    async function render() {
        const el = document.getElementById('sourcesGrid');
        if (!el) return;

        let sources, sante = [];
        try { sources = await API.sources.list(); }
        catch (e) {
            // Taxonomie P1.6. Cette page est celle qu'on ouvre JUSTEMENT quand
            // quelque chose ne répond plus : y afficher un code technique sans
            // action était le pire endroit pour le faire.
            MH.poserEtatErreur(el, e, { onRetry: () => render() });
            return;
        }

        if (!sources.length) {
            el.innerHTML = `
            <div class="empty-state">
                <div style="font-size:var(--t-3xl);margin-bottom:8px"></div>
                <div style="font-size:var(--t-m);color:var(--text);font-weight:500;margin-bottom:6px">Aucune extension installée</div>
                <div style="font-size:var(--t-s)">Place une source dans <code>server/extensions/&lt;id&gt;/index.js</code> et redémarre le backend.</div>
            </div>`;
            return;
        }

        // Audit AMEL-65 : la sante etait derriere un endpoint reserve a
        // l'admin, alors qu'elle repond a une question d'utilisateur —
        // « pourquoi cette source ne renvoie rien ? ». Chargee ici sans
        // bloquer : un echec laisse simplement les pastilles absentes.
        try { sante = await API.sources.health(); } catch (e) { sante = []; }
        const santeParId = new Map((sante || []).map(h => [h.id, h]));

        // Audit AMEL-66 : l'ordre de preference remplace le classement code en
        // dur (weebcentral puis sushiscan). Les sources non classees suivent,
        // dans leur ordre d'origine.
        sources = API.sources.sortByPreference(sources);
        const active = API.sources.current || sources[0].id;
        // Audit S9/CAT5 : désinstaller/réinstaller impactent toute l'instance —
        // le serveur exige désormais un rôle admin, l'UI s'aligne (les boutons
        // n'apparaissent plus pour un simple compte d'un hub multi-utilisateurs).
        const isAdmin = API.user?.role === 'admin';

        const card = (s) => {
        const disabled = !MH.isSourceEnabled(s.id);
        const h = santeParId.get(s.id);
        return `
        <div class="source-card ${s.id === active ? 'active' : ''}" data-id="${MH.esc(s.id)}" style="${disabled ? 'opacity:.55' : ''}"
             data-langue="${MH.esc(String(s.lang || '').toLowerCase())}" data-type="${(s.type === 'novel' || s.type === 'book') ? 'texte' : 'manga'}"
             data-contenu="${MH.esc(contenuDe(s))}" data-sante="${etatSante(h)}"
             data-texte="${MH.esc([s.name, s.id, s.description, s.lang].join(' ').toLowerCase())}">
            <div class="source-icon">${MH.esc((s.name || '?')[0])}</div>
            <div class="source-meta">
                <div class="source-name">
                    ${MH.esc(s.name)}
                    ${s.serveur ? '' : `<span class="source-version">v${MH.esc(s.version)}</span>`}
                    <span class="source-lang">${MH.esc(s.lang || '—')}</span>
                    ${(s.type === 'novel' || s.type === 'book') ? '<span class="source-type-badge">TEXTE</span>' : ''}
                    ${MH.html`${badgeContenu(contenuDe(s))}`}
                </div>
                <div class="source-desc">${MH.esc(s.description || '')}</div>
                ${MH.html`${origineDepot(s.depot)}`}
                ${pastilleSante(h)}
                ${MH.html`${demenagementPropose(s, h, isAdmin) || verificationDemandee(s, h)}`}
                <details class="source-details">
                    <summary>${MH.esc(resumeDetails(s))}</summary>
                    ${s.isolee ? MH.html`<div class="source-isolee">Tourne à part, sans accès au serveur. Sites permis : ${(s.hotes || []).join(', ') || 'aucun'}</div>` : ''}
                    ${hotesHTML(s)}
                    ${h && (h.oks || h.fails) ? mesuresSante(h) : ''}
                    ${MH.html`${historiqueSante(h)}`}
                    <div class="source-caps">
                        ${(s.capabilities || []).map(c => `<span class="source-cap">${MH.esc(c)}</span>`).join('')}
                    </div>
                </details>
                ${s.id === 'gutenberg' ? '<div id="catalogueLocal" class="cat-local" hidden></div>' : ''}
            </div>
            <div class="source-actions">
                ${disabled
                    ? `<span class="source-active-badge" style="background:var(--bg4);color:var(--text3)">Désactivée</span>`
                    : (s.id === active
                        ? '<span class="source-active-badge">✓ Active</span>'
                        : `<button class="btn btn-primary btn-sm" data-activate="${MH.esc(s.id)}">Activer</button>`)}
                <button class="btn btn-secondary btn-sm" data-test="${MH.esc(s.id)}" title="Vérifier que la source répond">Tester</button>
                ${isAdmin ? `<button class="btn btn-secondary btn-sm" data-reglages="${MH.esc(s.id)}" title="Langues, qualité, rythme de vérification…">Réglages</button>` : ''}
                <details class="source-plus">
                    <summary class="btn btn-ghost btn-sm" aria-label="Autres actions pour ${MH.esc(s.name)}" title="Autres actions">⋯</summary>
                    <div class="source-plus-menu">
                        <button class="source-plus-ligne" data-bac="${MH.esc(s.id)}" title="Dérouler la chaîne complète sur une série, sans activer la source">Essayer</button>
                        ${s.baseUrl ? `<button class="source-plus-ligne" data-site="${MH.esc(s.id)}" title="Ouvrir le site de la source dans le navigateur intégré">Ouvrir le site</button>` : ''}
                        <button class="source-plus-ligne" data-log="${MH.esc(s.id)}" title="Voir les derniers appels a cette source">Journal</button>
                        ${s.serveur ? '' : `<button class="source-plus-ligne" data-versions="${MH.esc(s.id)}" title="Ce qui a changé, version par version">Versions</button>`}
                        <button class="source-plus-ligne" data-up="${MH.esc(s.id)}" title="Remonter dans mon ordre de preference">Remonter dans ma liste</button>
                        <button class="source-plus-ligne" data-toggle-src="${MH.esc(s.id)}" title="${disabled ? 'Réactiver cette source' : 'Ne plus utiliser cette source (masquée en recherche)'}">${disabled ? 'Réactiver' : 'Désactiver'}</button>
                        ${isAdmin && !s.serveur ? `<button class="source-plus-ligne" data-uninstall-src="${MH.esc(s.id)}" title="Désinstaller complètement cette extension" style="color:var(--red-text,#a83232)">Désinstaller</button>` : ''}
                    </div>
                </details>
                <span class="source-test-result" data-test-result="${MH.esc(s.id)}" style="font-size:var(--t-xs);margin-left:6px"></span>
            </div>
        </div>`;
        };

        // Séparation claire : mangas d'un côté, textes de l'autre.
        // Audit BUG-05 : le tri ne connaissait que 'novel' alors que l'API expose
        // TROIS types — 'manga', 'novel' et 'book' (Gutenberg). Les 2 sources
        // Gutenberg, du texte pur, étaient donc affichées sous « Mangas —
        // Lecture en images ». On réutilise MH.isNovelSource, le point de vérité
        // déjà utilisé par le routage du lecteur (global.js), qui traite
        // correctement 'novel' ET 'book'.
        const isText = s => s.type === 'novel' || s.type === 'book';
        const mangas = sources.filter(s => !isText(s));
        const novels = sources.filter(isText);
        const group = (title, sub, list) => list.length ? `
            <div class="sources-group">
                <div class="sources-group-head">
                    <h2 class="sources-group-title">${title}</h2>
                    <span class="sources-group-sub">${sub}</span>
                    <span class="sources-group-count">${list.length}</span>
                </div>
                ${list.map(card).join('')}
            </div>` : '';

        // Extensions désinstallées (issue #2) : section pour réinstaller
        // (admins uniquement — audit S9 : la réinstallation impacte l'instance)
        let uninstalled = [];
        if (isAdmin) {
            try { uninstalled = await API.sources.uninstalled(); } catch (e) { window.MH?.err?.('sources.js', e); }
        }
        const reinstallSection = uninstalled.length ? `
            <div class="sources-group">
                <div class="sources-group-head">
                    <h2 class="sources-group-title">Désinstallées</h2>
                    <span class="sources-group-sub">Extensions que tu as retirées — tu peux les réinstaller</span>
                    <span class="sources-group-count">${uninstalled.length}</span>
                </div>
                ${uninstalled.map(id => `
                    <div class="source-card" style="opacity:.6">
                        <div class="source-icon">${MH.esc(id[0].toUpperCase())}</div>
                        <div class="source-meta"><div class="source-name">${MH.esc(id)}</div>
                            <div class="source-desc">Extension désinstallée.</div></div>
                        <div class="source-actions">
                            <button class="btn btn-primary btn-sm" data-reinstall-src="${MH.esc(id)}">Réinstaller</button>
                        </div>
                    </div>`).join('')}
            </div>` : '';

        el.innerHTML =
            group('Mangas', 'Lecture en images', mangas) +
            group('Romans', 'Light novels & web novels — lecture en texte', novels) +
            reinstallSection;

        catalogueLocal(document.getElementById('catalogueLocal'), isAdmin);
        armerFiltres(sources);

        // SRC-03 : le journal des versions d'une extension.
        el.querySelectorAll('[data-versions]').forEach(btn => {
            btn.addEventListener('click', () => {
                const s = sources.find(x => x.id === btn.dataset.versions);
                if (s) journalVersions(s);
            });
        });

        // Désinstaller (retire l'extension, persiste, recharge le serveur)
        el.querySelectorAll('[data-uninstall-src]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const id = btn.dataset.uninstallSrc;
                if (!await MH.confirm(`Désinstaller l'extension « ${id} » ?`, { message: 'Elle sera retirée de tes sources. Tu pourras la réinstaller ici à tout moment.', danger: true, okText: 'Désinstaller' })) return;
                try {
                    await API.sources.uninstall(id);
                    if (API.sources.current === id) {
                        const fb = sources.find(s => s.id !== id && MH.isSourceEnabled(s.id));
                        if (fb) API.sources.current = fb.id;
                    }
                    MH.toast('Extension désinstallée');
                    render();
                } catch (e) { MH.toastErreur(e); }
            });
        });
        el.querySelectorAll('[data-reinstall-src]').forEach(btn => {
            btn.addEventListener('click', async () => {
                try { await API.sources.reinstall(btn.dataset.reinstallSrc); MH.toast('Extension réinstallée ✓'); render(); }
                catch (e) { MH.toastErreur(e); }
            });
        });

        el.querySelectorAll('[data-activate]').forEach(btn => {
            btn.addEventListener('click', () => {
                API.sources.current = btn.dataset.activate;
                MH.toast('Source activée : ' + btn.dataset.activate);
                render();
            });
        });

        // Activer / Désactiver une source (audit §9) : une source désactivée est
        // exclue de la recherche multi-sources et ne peut pas devenir la source active.
        el.querySelectorAll('[data-toggle-src]').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.toggleSrc;
                const nowDisabled = MH.setSourceDisabled(id, MH.isSourceEnabled(id));
                if (nowDisabled && API.sources.current === id) {
                    // On bascule la source active vers une autre source encore active.
                    const fallback = sources.find(s => s.id !== id && MH.isSourceEnabled(s.id));
                    if (fallback) API.sources.current = fallback.id;
                }
                MH.toast(nowDisabled ? 'Source désactivée' : 'Source réactivée');
                render();
            });
        });

        // SRC-07 : ouvrir le site lui-même, pour passer À LA MAIN le contrôle
        // qu'il demande. Inko ne remplit rien et ne contourne rien.
        el.querySelectorAll('[data-site]').forEach(btn => {
            btn.addEventListener('click', () => {
                const s = sources.find(x => x.id === btn.dataset.site);
                if (s) ouvrirSite(s.baseUrl);
            });
        });

        // SRC-04 : les réglages propres à la source.
        el.querySelectorAll('[data-reglages]').forEach(btn => {
            btn.addEventListener('click', () => {
                const s = sources.find(x => x.id === btn.dataset.reglages);
                if (s) reglagesSource(s);
            });
        });

        // SRC-05 : indiquer la nouvelle adresse d'un site qui a déménagé.
        el.querySelectorAll('[data-adresse]').forEach(btn => {
            btn.addEventListener('click', () => {
                const s = sources.find(x => x.id === btn.dataset.adresse);
                if (s) changerAdresse(s, render);
            });
        });

        // Tester la connexion d'une source (audit §7.3 rec 2) : appel léger, on
        // affiche succès ✓ ou l'erreur brute à côté du bouton.
        el.querySelectorAll('[data-test]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const id = btn.dataset.test;
                const out = el.querySelector(`[data-test-result="${CSS.escape(id)}"]`);
                btn.disabled = true; const prev = btn.textContent; btn.textContent = '…';
                if (out) { out.style.color = 'var(--text3)'; out.textContent = 'test en cours…'; }
                try {
                    const r = await API.sources.test(id);
                    if (out) {
                        out.style.color = r.ok ? '#22c55e' : '#ef4444';
                        out.textContent = r.ok ? `✓ répond${Number.isFinite(r.ms) ? ` en ${formaterMs(r.ms)}` : ''} (${r.count} résultat${r.count > 1 ? 's' : ''})` : `✗ ${r.error || 'échec'}`;
                    }
                } catch (e) {
                    if (out) { out.style.color = '#ef4444'; out.textContent = '✗ ' + (e.message || 'échec'); }
                } finally { btn.disabled = false; btn.textContent = prev; }
            });
        });

        // PAGE-14 : toutes d'un coup, et le bilan en une vue. Une à une : ce sont
        // de vrais sites, et un bilan n'a pas besoin d'être instantané.
        const tout = document.getElementById('btnTesterTout');
        const aTester = sources.filter(s => MH.isSourceEnabled(s.id));
        if (tout) {
            tout.hidden = aTester.length < 2;
            tout.onclick = async () => {
                const zone = document.getElementById('bilanSources'), texte = tout.textContent, bilan = [];
                tout.disabled = true;
                zone.hidden = false;
                for (const [i, s] of aTester.entries()) {
                    tout.textContent = `${i + 1} / ${aTester.length}`;
                    let r;
                    try { r = await API.sources.test(s.id); } catch (e) { r = { ok: false, error: e.message }; }
                    bilan.push({ nom: s.name || s.id, ...r });
                    const bons = bilan.filter(b => b.ok).length;
                    zone.innerHTML = MH.html`<strong>${bons} source(s) sur ${bilan.length} répondent</strong>
                        <ul>${[...bilan].sort((a, b) => Number(a.ok) - Number(b.ok)).map(b => MH.html`<li class="${b.ok ? 'bon' : 'ko'}"><span>${b.ok ? '✓' : '✗'} ${b.nom}</span><span>${b.ok ? (Number.isFinite(b.ms) ? formaterMs(b.ms) : 'répond') : (b.error || 'échec')}</span></li>`)}</ul>`;
                }
                tout.disabled = false;
                tout.textContent = texte;
            };
        }

        // ── Le bac a sable : essayer AVANT d'activer ────────────
        //
        // « Tester » ne repond qu'a « la source repond-elle ? ». Une
        // source peut repondre a une recherche et ne jamais rendre de
        // chapitres : on le decouvrait en l'activant. Ici on deroule la
        // chaine entiere sur une serie, et chaque etape se lit
        // separement — une source casse presque toujours a UNE etape.
        el.querySelectorAll('[data-bac]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const id = btn.dataset.bac;
                const q = await MH.prompt(
                    'Essayer « ' + id + ' » sur quelle série ?',
                    { placeholder: 'laisse vide pour prendre ce que la source met en avant' });
                if (q === null) return;            // annulé
                const out = el.querySelector(`[data-test-result="${CSS.escape(id)}"]`);
                btn.disabled = true; const prev = btn.textContent; btn.textContent = '…';
                if (out) { out.style.color = 'var(--text3)'; out.textContent = 'essai en cours…'; }
                try {
                    const r = await API.sources.bacASable(id, q);
                    if (!r.ok) throw new Error(r.error || 'essai impossible');
                    if (out) { out.style.color = 'var(--text3)'; out.textContent = ''; }
                    // En TEXTE, pas en HTML : ce rapport contient des
                    // titres et des messages d'erreur venus d'un site
                    // tiers. Les rendre en HTML ouvrirait une injection
                    // dans la page des reglages, pour un gras.
                    MH.alert(rapportBac(r), { title: 'Essai de « ' + id + ' »' });
                } catch (e) {
                    if (out) { out.style.color = 'var(--red-text)'; out.textContent = '✗ ' + (e.message || 'échec'); }
                } finally { btn.disabled = false; btn.textContent = prev; }
            });
        });

        // Audit AMEL-68 : le journal des derniers appels. Quand une source
        // casse, l'utilisateur voyait « Erreur » et rien d'autre — impossible
        // de distinguer un site tombe, un site qui nous limite, et une source
        // simplement lente.
        el.querySelectorAll('[data-log]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const id = btn.dataset.log;
                btn.disabled = true;
                try {
                    const j = await API.sources.log(id, 20);
                    if (!j.entries.length) {
                        MH.alert('Aucun appel enregistre pour cette source depuis le dernier demarrage du serveur.',
                            { title: 'Journal — ' + id });
                        return;
                    }
                    const lignes = j.entries.map(e => {
                        const h = new Date(e.at).toLocaleTimeString((typeof MH !== 'undefined' && MH.locale ? MH.locale() : 'fr-FR'));
                        const op = e.op ? ` ${e.op}` : '';
                        return e.ok
                            ? `${h}${op} — ok en ${e.ms} ms`
                            : `${h}${op} — ECHEC (${e.status || '?'}) ${e.error || ''}`;
                    }).join(String.fromCharCode(10));
                    MH.alert(
                        `${j.okRate}% de reussite sur les ${j.entries.length} derniers appels`
                        + (j.medianMs != null ? `, ${j.medianMs} ms en mediane` : '')
                        + String.fromCharCode(10, 10)
                        + lignes,
                        { title: 'Journal — ' + id });
                } catch (e) { MH.toastErreur(e); }
                finally { btn.disabled = false; }
            });
        });

        // Audit AMEL-66 : remonter une source dans son ordre de preference.
        // Une seule direction suffit : remonter la derniere revient a
        // descendre celles du dessus, et deux boutons par carte encombreraient
        // une ligne d'actions deja chargee.
        el.querySelectorAll('[data-up]').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.up;
                // On repart de l'ordre AFFICHE, pas de la preference stockee :
                // elle peut etre vide ou incomplete, et l'utilisateur classe
                // ce qu'il voit.
                // `.source-card` sert AUSSI aux encarts de mise a jour et aux
                // extensions desinstallees, qui n'ont pas de data-id : sans le
                // filtre, la liste commencait par des `undefined` et le
                // deplacement portait a cote.
                const affiche = [...el.querySelectorAll('.source-card[data-id]')].map(c => c.dataset.id);
                const i = affiche.indexOf(id);
                if (i <= 0) { MH.toast('Deja en tete'); return; }
                affiche.splice(i - 1, 0, affiche.splice(i, 1)[0]);
                API.sources.order = affiche;
                MH.toast('Ordre de preference mis a jour');
                render();
            });
        });
    }

    function ilYA(ts) {
        const s = Math.floor((Date.now() - ts) / 1000);
        if (s < 60) return "a l'instant";
        if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
        if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
        return MH.date(ts);
    }

    // Audit AMEL-65 : etat de la source, en clair. `source-health.js`
    // collectait deja ces compteurs ; seul l'admin pouvait les voir.
    /**
     * Les hôtes qu'une source va contacter — AVANT de l'activer.
     *
     * La page n'affichait que `baseUrl`, le site lui-même. Or beaucoup de
     * sources servent leurs planches depuis des CDN distincts, et elles
     * les DÉCLARENT : `imageHosts`. WeebCentral en annonce quatre
     * (planeptune.us, lastation.us, lowee.us, compsci88.com), SushiScan
     * deux. Aucun n'apparaissait nulle part.
     *
     * Ce n'est pas de la curiosité : ces hôtes élargissent la liste
     * blanche du proxy d'images. `image.controller.js` le dit —
     * « ajouter une source n'ouvre que ce que cette source annonce », et
     * sans le proxy le lecteur charge en direct, « exposant l'IP de
     * l'utilisateur au site source à chaque page tournée ». Activer une
     * source, c'est donc décider quels serveurs verront passer sa
     * lecture. On ne décide pas d'une chose qu'on ne voit pas.
     *
     * La ligne d'explication ne sort que s'il Y A des hôtes en plus :
     * sur une source qui se sert elle-même, elle n'apprendrait rien.
     */
    function hote(u) {
        try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return String(u || '').trim(); }
    }
// ── Les titres de Gutenberg, sur le hub (FEA-10) ────────
    //
    // Chercher sans réseau, et sans attendre Gutendex. Le téléchargement est
    // un geste explicite : rien ne part tant que personne n'a appuyé.
    async function catalogueLocal(el, isAdmin) {
        if (!el) return;
        let etat;
        try { etat = await API.sources.catalogue(); }
        catch (e) { return; }                        // sans hub : rien à proposer
        if (!etat.present && !isAdmin) return;
        el.innerHTML = etat.present
            ? `<span>${MH.esc(etat.titres.toLocaleString(document.documentElement.lang || 'fr'))} titres cherchables hors ligne, relevés le ${MH.esc(MH.date(etat.date))}.</span>
               ${isAdmin ? '<button class="btn btn-secondary btn-sm" data-cat="prendre">Mettre à jour</button><button class="btn btn-ghost btn-sm" data-cat="effacer">Supprimer</button>' : ''}`
            : `<span>Garder la liste des titres ici : recherche immédiate, même sans réseau.</span>
               <button class="btn btn-secondary btn-sm" data-cat="prendre">Télécharger la liste (6 Mo)</button>`;
        el.hidden = false;
        const agir = (quoi, fn, fait) => el.querySelector(`[data-cat="${quoi}"]`)?.addEventListener('click', async (ev) => {
            const b = ev.currentTarget;
            b.disabled = true; b.textContent = 'En cours…';
            try { await fn(); MH.toast(fait); } catch (e) { MH.toastErreur(e); }
            catalogueLocal(el, isAdmin);
        });
        agir('prendre', () => API.sources.telechargerCatalogue(), 'Liste des titres à jour');
        agir('effacer', () => API.sources.supprimerCatalogue(), 'Liste des titres supprimée');
    }

    function hotesHTML(s) {
        const isAdmin = API.user?.role === 'admin';
        const origine = hote(s.baseUrl);
        const site = s.adresse ? hote(s.adresse) : origine;
        const images = (s.imageHosts || []).map(h => String(h || '').trim().toLowerCase())
            .filter(h => h && h !== site);
        const puce = (h, titre) => `<span class="source-hote" title="${MH.esc(titre)}">${MH.esc(h)}</span>`;
        return `<div class="source-hotes">
            ${site ? puce(site, s.adresse ? `Nouvelle adresse du site, au lieu de ${origine}` : 'Le site de la source') : ''}
            ${s.adresse ? `<span class="source-hotes-note">a déménagé (avant : ${MH.esc(origine)})</span>` : ''}
            ${isAdmin && s.baseUrl ? `<button class="btn btn-ghost btn-sm source-hote-modifier" data-adresse="${MH.esc(s.id)}" title="Le site a déménagé : indiquer sa nouvelle adresse">Changer l’adresse</button>` : ''}
            ${images.map(h => puce(h, 'Sert les images de cette source')).join('')}
            ${images.length ? `<span class="source-hotes-note">${images.length === 1
        ? 'Les images viennent d’un autre serveur. L’activer l’autorise lui aussi.'
        : `Les images viennent de ${images.length} autres serveurs. Les activer les autorise aussi.`}</span>` : ''}
        </div>`;
    }

    /** Le titre du repli. Les serveurs en plus s'y disent : c'est ce qu'on doit
     *  savoir AVANT d'activer, sans avoir à déplier. */
    function resumeDetails(s) {
        const site = s.adresse ? hote(s.adresse) : hote(s.baseUrl);
        const n = (s.imageHosts || []).map((h) => String(h || '').trim().toLowerCase()).filter((h) => h && h !== site).length;
        return !n ? 'Détails' : n === 1 ? 'Détails · images sur un autre serveur' : `Détails · images sur ${n} autres serveurs`;
    }

    function pastilleSante(h) {
        if (!h || (!h.oks && !h.fails)) {
            return `<div class="src-sante" style="color:var(--text3)">Pas encore interrogée depuis le démarrage</div>`;
        }
        // `streak` = echecs CONSECUTIFS : c'est lui qui dit si la source est
        // cassee MAINTENANT, la ou un total d'echecs melerait des incidents
        // vieux de plusieurs heures.
        const casse = h.streak >= 3;
        const fragile = !casse && h.streak > 0;
        // SRC-02 : la panne qui répond 200. Une source dont le site a changé de
        // balisage ne lève aucune erreur — elle analyse une page qu'elle ne
        // comprend plus et rend une liste vide. `streak` reste donc à zéro et
        // la pastille affichait « Operationnelle ». C'est ainsi que novelbin
        // est restée verte ici pendant que le job hebdomadaire la déclarait
        // morte depuis quatre semaines.
        const muette = !casse && !fragile && h.vides > 0 && !h.oks;
        const couleur = casse ? 'var(--red-text,#ef4444)'
            : (fragile || muette) ? '#f59e0b' : 'var(--green-text,#22c55e)';
        const etat = casse ? 'Ne répond plus'
            : muette ? 'Repond, mais ne renvoie rien'
                : fragile ? 'Instable' : 'Operationnelle';
        // EXT-12 : en pause (EXT-11), elle n'est plus appelée pendant un
        // moment ; on dit quand elle sera réessayée, et que « Tester » force.
        const pause = h.pauseMs > 0
            ? ` — mise en pause, nouvel essai dans ${Math.max(1, Math.round(h.pauseMs / 1000))} s (« Tester » réessaie tout de suite)` : '';
        const detail = pause || (casse && h.error ? ` — ${h.error.slice(0, 90)}`
            : muette ? ' — le site a probablement changé' : '');
        const quand = h.okAt ? ` · dernier succès ${ilYA(h.okAt)}` : '';
        return `<div class="src-sante" style="color:${couleur}">
            <span class="src-sante-point" style="background:${couleur}"></span>${MH.esc(etat)}${MH.esc(detail)}
            <span style="color:var(--text3)">${MH.esc(quand)}</span></div>`;
    }

    // « ⋯ » : un seul menu ouvert, fermé par un choix, un clic ailleurs ou Échap.
    const fermerMenus = (sauf) => document.querySelectorAll('.source-plus[open]').forEach(d => { if (d !== sauf) d.open = false; });
    document.addEventListener('click', (e) => fermerMenus(e.target.closest('.source-plus-ligne') ? null : e.target.closest('.source-plus')));
    document.addEventListener('keydown', (e) => {
        const d = e.key === 'Escape' && document.querySelector('.source-plus[open]');
        if (d) { d.open = false; d.querySelector('summary').focus(); }
    });

    // Ce que l'état ne dit pas : la vitesse, et la part de requêtes perdues.
    // Mesuré sur les dernières requêtes réelles (au plus 40) ; en dessous de
    // trois, une moyenne ne voudrait rien dire.
    // Le rapport du bac a sable, en TEXTE. Une etape par ligne, avec son
    // temps : c'est la forme qui se colle dans un ticket.
    //
    // Pas de HTML, et ce n'est pas un detail : ces lignes contiennent des
    // titres d'oeuvres et des messages d'erreur venus d'un SITE TIERS.
    // Les rendre en HTML ouvrirait une injection dans la page des
    // reglages, en echange d'un gras.
    function rapportBac(r) {
        const L = [];
        if (r.titre) L.push('Série essayée : ' + r.titre);
        L.push('');
        for (const e of r.etapes || []) {
            const marque = e.ok ? '✓' : '✗';
            const quoi = e.ok ? (e.detail || '') : (e.erreur || e.detail || 'échec');
            L.push(`${marque}  ${e.etape} — ${formaterMs(e.ms)}`);
            // Un tiret, pas des espaces : la modale rend le texte en
            // `pre-line`, qui COLLAPSE les espaces de debut de ligne.
            // Verifie dans la page — l'indentation disparaissait.
            if (quoi) L.push('— ' + quoi);
        }
        L.push('');
        L.push(r.verdict || '');
        L.push('');
        L.push('Aucune source n’a été activée, et rien n’a été enregistré.');
        return L.join('\n');
    }

    function formaterMs(ms) { return ms >= 1000 ? `${(ms / 1000).toFixed(1).replace('.', ',')} s` : `${ms} ms`; }
    // SRC-06 : sept jours de disponibilité, une barre par jour, et la
    // dernière panne avec sa cause en français. Rien tant que la source n'a
    // pas servi : une courbe vide ne dirait rien.
    /**
     * SRC-07 : le site demande une vérification (anti-robots, 403, 429).
     *
     * Inko ne la contourne pas : il le dit, et ouvre le site pour que la
     * personne la passe elle-même. Dans l'app de bureau, c'est une fenêtre
     * Inko à part (commande `ouvrir_site`), sans aucun accès à l'app ; sur
     * le web et Android, un nouvel onglet du navigateur.
     */
    const RE_VERIFICATION = /cloudflare|challenge|captcha|just a moment|attention required|v[ée]rification|anti-?robot|\b403\b|forbidden|\b429\b|too many|trop de requ/i;
    function demandeVerification(h) {
        if (!h) return false;
        if (h.streak > 0 && RE_VERIFICATION.test(h.error || '')) return true;
        const panne = h.historique && h.historique.dernierePanne;
        // La dernière panne ne compte que si rien n'a réussi depuis.
        return !!(panne && RE_VERIFICATION.test(panne.cause || '') && !(h.okAt && h.okAt > panne.at));
    }

    function verificationDemandee(s, h) {
        if (!s.baseUrl || !demandeVerification(h)) return '';
        return MH.html`<div class="src-verif" role="note">
            <span>Le site demande une vérification. Ouvrez-le et passez-la vous-même, puis appuyez sur « Tester ».</span>
            <button class="btn btn-primary btn-sm" data-site="${s.id}">Ouvrir le site</button>
        </div>`;
    }

    /**
     * SRC-05 : le nom de domaine ne répond plus, ou son certificat est
     * tombé. C'est souvent qu'un site a déménagé : on le propose, et un
     * administrateur peut indiquer la nouvelle adresse sans attendre une
     * mise à jour de l'extension. Inko ne devine pas l'adresse lui-même.
     */
    const RE_DEMENAGEMENT = /enotfound|getaddrinfo|eai_again|nom de domaine|cert|ssl|tls|self.signed|unable to verify/i;
    function demenagementPropose(s, h, isAdmin) {
        if (!s.baseUrl || !h) return '';
        const panne = h.historique && h.historique.dernierePanne;
        const touche = (h.streak > 0 && RE_DEMENAGEMENT.test(h.error || ''))
            || !!(panne && RE_DEMENAGEMENT.test(panne.cause || '') && !(h.okAt && h.okAt > panne.at));
        if (!touche) return '';
        return MH.html`<div class="src-verif" role="note">
            <span>${s.adresse ? 'La nouvelle adresse ne répond pas non plus.' : 'Le site ne répond plus à son adresse : il a peut-être déménagé.'}${isAdmin ? '' : ' Un administrateur peut indiquer sa nouvelle adresse.'}</span>
            ${isAdmin ? MH.html`<button class="btn btn-primary btn-sm" data-adresse="${s.id}">Indiquer la nouvelle adresse</button>` : ''}
        </div>`;
    }

    /**
     * SRC-04 : la feuille des réglages d'une source. Ce qui s'y trouve est
     * DÉCLARÉ par l'extension (langues, qualité…), plus le rythme de
     * vérification que le hub offre à toutes. La page ne connaît aucun
     * réglage d'avance : elle peint ce qu'on lui décrit.
     */
    async function reglagesSource(s) {
        if (!MH.feuille) return;
        let r;
        try { r = await API.sources.reglages(s.id); } catch (e) { MH.toastErreur(e); return; }
        const corps = document.createElement('form');
        corps.className = 'src-reglages';
        corps.innerHTML = MH.html`${r.reglages.map((x) => {
            const id = 'srcReg-' + x.cle;
            const aide = x.aide ? MH.html`<span class="src-reglages-aide" id="${id + '-aide'}">${x.aide}</span>` : '';
            if (x.type === 'toggle') {
                return MH.html`<label class="src-reglages-ligne src-reglages-case"><input type="checkbox" id="${id}" data-cle="${x.cle}" ${r.valeurs[x.cle] ? MH.brut('checked') : ''}>
                    <span>${x.libelle}</span></label>${aide}`;
            }
            return MH.html`<div class="src-reglages-ligne"><label for="${id}">${x.libelle}</label>
                <select class="set-input" id="${id}" data-cle="${x.cle}" ${x.aide ? MH.brut(`aria-describedby="${MH.esc(id)}-aide"`) : ''}>${x.options.map((o) =>
                    MH.html`<option value="${o.valeur}" ${o.valeur === r.valeurs[x.cle] ? MH.brut('selected') : ''}>${o.libelle}</option>`)}</select></div>${aide}`;
        })}<p class="src-adresse-erreur" role="alert"></p>`;
        const err = corps.querySelector('.src-adresse-erreur');
        MH.feuille({ titre: 'Réglages de ' + s.name, hauteur: 'filtres', contenu: corps, actions: [
            { libelle: 'Enregistrer', principal: true, onClick: async (f) => {
                const v = {};
                corps.querySelectorAll('[data-cle]').forEach((c) => {
                    v[c.dataset.cle] = c.type === 'checkbox' ? /** @type {HTMLInputElement} */ (c).checked : /** @type {HTMLSelectElement} */ (c).value;
                });
                err.textContent = '';
                try {
                    await API.sources.enregistrerReglages(s.id, v);
                    f?.fermer?.();
                    MH.toast('Réglages de ' + s.name + ' enregistrés');
                } catch (e) { err.textContent = e.message || 'Enregistrement impossible'; }
            } }] });
    }

    function changerAdresse(s, apres) {
        if (!MH.feuille) return;
        const corps = document.createElement('div');
        corps.className = 'src-adresse';
        corps.innerHTML = MH.html`
            <p>Si ${s.name} a changé de nom de domaine, indiquez sa nouvelle adresse. Inko y enverra ses requêtes à la place de <strong>${hote(s.baseUrl)}</strong>.</p>
            <label class="set-row-label" for="srcAdresse">Nouvelle adresse</label>
            <input class="set-input" id="srcAdresse" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://" value="${s.adresse || ''}">
            <p class="src-adresse-aide">Vérifiez l’adresse sur une page officielle du site : une fausse adresse verrait passer tout ce que vous lisez sur cette source.</p>
            <p class="src-adresse-erreur" role="alert"></p>`;
        const champ = /** @type {HTMLInputElement} */ (corps.querySelector('#srcAdresse'));
        const err = corps.querySelector('.src-adresse-erreur');
        const enregistrer = async (f, valeur) => {
            err.textContent = '';
            try {
                await API.enregistrerReseau({ adresses: { [s.id]: valeur } });
                f?.fermer?.();
                MH.toast(valeur ? 'Nouvelle adresse enregistrée. Appuyez sur « Tester » pour vérifier.' : 'Adresse d’origine rétablie');
                apres();
            } catch (e) { err.textContent = e.message || 'Enregistrement impossible'; champ.focus(); }
        };
        const actions = [];
        if (s.adresse) actions.push({ libelle: 'Revenir à l’adresse d’origine', onClick: (f) => enregistrer(f, '') });
        actions.push({ libelle: 'Enregistrer', principal: true, onClick: (f) => enregistrer(f, champ.value.trim()) });
        MH.feuille({ titre: 'Adresse de ' + s.name, hauteur: 'filtres', contenu: corps, actions });
        setTimeout(() => champ.focus(), 50);
    }

    async function ouvrirSite(adresse) {
        let u;
        try { u = new URL(adresse); } catch (e) { MH.toast('Adresse du site invalide'); return; }
        if (u.protocol !== 'https:' && u.protocol !== 'http:') { MH.toast('Adresse du site invalide'); return; }
        const invoke = window.__TAURI__?.core?.invoke;
        let ouvert = false;
        if (invoke) {
            // Une app de bureau plus ancienne n'a pas la commande : on
            // retombe alors sur le navigateur par défaut.
            try { await invoke('ouvrir_site', { adresse: u.href }); ouvert = true; } catch (e) { ouvert = false; }
        }
        if (!ouvert) window.open(u.href, '_blank', 'noopener');
        MH.toast('Une fois la vérification passée, appuyez sur « Tester ».');
    }

    // ── SRC-03 : la boutique — chercher, filtrer, lire les versions ──
    const CONTENUS = { sur: null, mixte: ['source-contenu-mixte', '+18 à part'], adulte: ['source-nsfw', '18+'] };
    /** 'sur' | 'mixte' | 'adulte' : déclaré par le hub, sinon déduit de `nsfw`. Pure. */
    function contenuDe(s) {
        return ['sur', 'mixte', 'adulte'].includes(s && s.contenu) ? s.contenu : (s && s.nsfw ? 'adulte' : 'sur');
    }
    function badgeContenu(c) {
        const b = CONTENUS[c];
        return b ? MH.html`<span class="${b[0]}" title="${c === 'mixte' ? 'Des titres pour adultes, montrés seulement dans l’espace +18' : 'Contenu pour adultes'}">${b[1]}</span>` : '';
    }
    /** 'ok' | 'ko' | '' d'après la santé mesurée. Pure. */
    function etatSante(h) {
        if (!h || (!h.oks && !h.fails && !h.vides)) return '';
        // Mêmes seuils que la pastille : échecs à la suite, réponses vides, ou trop d'échecs.
        if (h.streak > 0 || (h.vides > 0 && !h.oks) || h.tauxEchec >= 20) return 'ko';
        return h.oks > 0 ? 'ok' : '';
    }
    /** Les cartes visibles pour ces filtres. Pure, sur des objets { langue, type, contenu, sante, texte }. */
    function filtrer(cartes, f) {
        const mots = String(f.texte || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/).filter(Boolean);
        return cartes.filter(c => {
            const texte = String(c.texte || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            return (!f.langue || c.langue === f.langue)
                && (!f.type || c.type === f.type)
                && (!f.contenu || c.contenu === f.contenu)
                && (!f.sante || c.sante === f.sante)
                && mots.every(m => texte.includes(m));
        });
    }
    window.MHSources = { rendre: () => render() };
    window.MH._boutique = { contenuDe, etatSante, filtrer };   // exposé pour les tests

    function armerFiltres(sources) {
        const form = document.getElementById('boutiqueFiltres');
        const grille = document.getElementById('sourcesGrid');
        if (!form || !grille) return;
        form.hidden = sources.length < 2;
        const langues = [...new Set(sources.map(s => String(s.lang || '').toLowerCase()).filter(Boolean))].sort();
        const sel = document.getElementById('bfLangue');
        const choisie = sel.value;
        sel.innerHTML = MH.html`<option value="">Toutes les langues</option>${langues.map(l => MH.html`<option value="${l}">${l.toUpperCase()}</option>`)}`;
        if (langues.includes(choisie)) sel.value = choisie;
        const appliquer = () => {
            const f = { texte: form.bfTexte.value, langue: form.bfLangue.value, type: form.bfType.value, contenu: form.bfContenu.value, sante: form.bfSante.value };
            const cartes = [...grille.querySelectorAll('.source-card[data-langue]')];
            const visibles = new Set(filtrer(cartes.map(c => ({ el: c, ...c.dataset })), f).map(c => c.el));
            cartes.forEach(c => { c.hidden = !visibles.has(c); });
            grille.querySelectorAll('.sources-group').forEach(g => {
                const n = g.querySelectorAll('.source-card[data-langue]:not([hidden])').length;
                if (g.querySelector('.source-card[data-langue]')) g.hidden = n === 0;
            });
            const actif = Object.values(f).some(Boolean);
            document.getElementById('bfCompte').textContent = actif ? `${visibles.size} sur ${cartes.length}` : '';
            let vide = grille.querySelector('.boutique-vide');
            if (actif && !visibles.size) {
                if (!vide) { vide = document.createElement('p'); vide.className = 'boutique-vide'; grille.prepend(vide); }
                vide.textContent = 'Aucune extension ne correspond à ces filtres.';
            } else if (vide) vide.remove();
        };
        if (!form.dataset.arme) {
            form.dataset.arme = '1';
            form.addEventListener('input', appliquer);
            form.addEventListener('submit', (e) => e.preventDefault());
        }
        appliquer();
    }

    async function journalVersions(s) {
        const corps = document.createElement('div');
        corps.className = 'versions-journal';
        corps.innerHTML = MH.html`<p class="versions-actuelle">Installée : v${s.version}</p><div class="spinner-inline"></div>`;
        MH.feuille({ titre: 'Versions de ' + s.name, hauteur: 'edition', contenu: corps,
            actions: [{ libelle: 'Fermer', principal: true, onClick: (f) => f.fermer() }] });
        let versions = [];
        try { versions = (await API.sources.versions(s.id)).versions || []; }
        catch (e) { corps.innerHTML = MH.html`<p class="versions-vide">${e.network ? 'Réseau indisponible.' : (e.data && e.data.error) || e.message}</p>`; return; }
        corps.innerHTML = versions.length
            ? MH.html`<p class="versions-actuelle">Installée : v${s.version}</p><ol class="versions-liste">${versions.map(v => MH.html`<li${v.version === s.version ? MH.brut(' class="versions-installee"') : ''}>
                <h3>v${v.version}${v.date ? MH.html` <span>· ${MH.date ? MH.date(v.date) : v.date}</span>` : ''}${v.version === s.version ? MH.brut(' <span>· installée</span>') : ''}</h3>
                <ul>${v.notes.map(n => MH.html`<li>${n}</li>`)}</ul></li>`)}</ol>`
            : MH.html`<p class="versions-actuelle">Installée : v${s.version}</p><p class="versions-vide">${s.depot ? 'Ce dépôt ne publie pas de journal des versions.' : 'Aucun journal publié pour cette extension.'}</p>`;
    }

    function historiqueSante(h) {
        const hist = h && h.historique;
        if (!hist || hist.dispo == null) return '';
        const noms = ['il y a 6 j', 'il y a 5 j', 'il y a 4 j', 'il y a 3 j', 'avant-hier', 'hier', 'aujourd’hui'];
        const barres = hist.jours.map((j, i) => {
            const d = j.dispo;
            const classe = d == null ? 'src-jour-vide' : d >= 95 ? 'src-jour-ok' : d >= 60 ? 'src-jour-moyen' : 'src-jour-ko';
            const titre = d == null ? `${noms[i]} : pas appelée` : `${noms[i]} : ${d} % de réussite (${j.oks + j.fails} requêtes)`;
            return MH.html`<span class="${'src-jour ' + classe}" style="${'--h:' + (d == null ? 8 : Math.max(12, d)) + '%'}" title="${titre}"></span>`;
        });
        const panne = hist.dernierePanne;
        return MH.html`<div class="src-histo">
            <div class="src-histo-barres" role="img" aria-label="${'Disponibilité sur 7 jours : ' + String(hist.dispo).replace('.', ',') + ' %'}">${barres}</div>
            <span class="src-histo-texte">${String(hist.dispo).replace('.', ',')} % sur 7 jours${panne ? MH.html` · dernière panne ${ilYA(panne.at)} : ${panne.cause}` : ' · aucune panne'}</span>
        </div>`;
    }

    function mesuresSante(h) {
        if (!h || !(h.requetes >= 3)) return '';
        const lente = h.latenceMs >= 3000, perdue = h.tauxEchec >= 20;
        const parts = [];
        if (h.latenceMs != null) parts.push(`<span${lente ? ' class="src-mesure-alerte"' : ''}>${MH.esc(formaterMs(h.latenceMs))}</span>`);
        parts.push(`<span${perdue ? ' class="src-mesure-alerte"' : ''}>${h.tauxEchec} % d’échecs</span>`);
        return `<div class="src-mesures" title="Médiane des temps de réponse et part des requêtes échouées, sur les ${h.requetes} dernières">${parts.join(' · ')} <span class="src-mesures-base">sur ${h.requetes} requêtes</span></div>`;
    }
})();
