// ============================================================
// migration.js — déménager une série vers une autre source
// ------------------------------------------------------------
// Audit XIII.1. Trois sources ne répondent plus et 13 séries en dépendent :
// leur progression, leurs notes et leurs signets existent toujours, mais
// l'œuvre est devenue inatteignable. Sans ce parcours, une source qui casse
// est une perte sèche.
//
// ── Deux partis pris d'interface ────────────────────────────
//
// 1. LE SCORE EST AFFICHÉ, JAMAIS APPLIQUÉ. Aucune sélection par défaut :
//    l'utilisateur choisit, en voyant le titre, le nombre de chapitres et
//    l'écart. Présélectionner « le meilleur » ferait valider sans lire — et
//    une migration vers la mauvaise œuvre est invisible une fois faite.
//
// 2. L'ANNULATION EST DANS LE MESSAGE DE SUCCÈS. Elle vit sept jours côté
//    serveur, mais c'est dans les secondes qui suivent qu'on s'aperçoit de
//    l'erreur. La proposer plus tard, dans un écran de réglages, revient à ne
//    pas la proposer.
//
// Aucun gestionnaire en ligne (`onclick=`) : la CSP de l'application installée
// les bloque, et c'est exactement ce qui rendait le lecteur inutilisable en
// 2.5.7 (DESK-01). Tout passe par `addEventListener`.
(function () {
    'use strict';
    if (window.MH?.ouvrirMigration) return;      // déjà chargé

    const esc = (s) => window.MH?.esc ? window.MH.esc(s) : String(s ?? '');

    // Ce que la migration sait transporter. L'ordre est celui de l'écran ;
    // `defaut` dit ce qui est coché à l'ouverture — tout, sauf rien.
    const ELEMENTS = [
        { cle: 'favori',        label: 'Favori' },
        { cle: 'progression',   label: 'Progression' },
        { cle: 'chapitres_lus', label: 'Chapitres lus' },
        { cle: 'notes',         label: 'Notes' },
        { cle: 'notation',      label: 'Notation' },
        { cle: 'signets',       label: 'Signets' },
    ];

    function stylesMasse() {
        window.MH.poserStyle('migr-masse-css', `
        .migr-masse{width:min(760px,94vw)!important;max-width:none!important}
        .migr-cible{display:flex;align-items:center;gap:10px;margin:14px 0;font-size:var(--t-s)}
        .migr-cible select,.migr-ligne select{flex:1;min-width:0;height:34px;border-radius:8px;border:1px solid var(--border2);background:var(--bg3);color:var(--text);padding:0 8px}
        .migr-barre{height:6px;border-radius:6px;background:var(--bg4);overflow:hidden;margin:12px 0 4px}
        .migr-barre span{display:block;height:100%;width:0;background:var(--accent);transition:width var(--transition2)}
        .migr-revue{max-height:52vh;overflow:auto;margin:10px 0;border:1px solid var(--border);border-radius:10px}
        .migr-ligne{display:grid;grid-template-columns:22px minmax(0,1fr) minmax(0,1.3fr);gap:10px;align-items:center;padding:8px 10px;border-bottom:1px solid var(--border)}
        .migr-ligne:last-child{border-bottom:0}
        .migr-ligne.vide{opacity:.6}
        .migr-ligne-titre{font-size:var(--t-s);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .migr-ligne-titre small{display:block;font-weight:400;color:var(--text3);font-size:var(--t-xs)}
        .migr-rien{font-size:var(--t-s);color:var(--text3)}
        @media (max-width:560px){.migr-ligne{grid-template-columns:22px 1fr}.migr-ligne select,.migr-rien{grid-column:2}}`);
    }

    const accord = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;
    const nomDe = (id) => window.MH?.sourceName?.(id) || id || '';
    // Le score sert à trier. Écrit tel quel (« 79 »), il ne disait rien : on dit
    // ce qu'il mesure. 79 est le plus haut quand le titre est exactement le même.
    const MEME_TITRE = 79;
    const rapproche = (s) => (s >= MEME_TITRE ? ['Même titre', 'bon'] : s >= 60 ? ['Titre proche', 'moyen'] : ['Autre titre', '']);

    function styles() {
        stylesMasse();
        window.MH.poserStyle('mh-migr-css', `
        .migr-modal{width:min(560px,95vw);max-height:88vh;overflow:auto}
        .migr-sub{font-size:var(--t-s);color:var(--text3);margin:-2px 0 14px}
        .migr-liste{display:flex;flex-direction:column;gap:var(--sp-1);margin:6px 0 4px}
        .migr-cand{display:flex;gap:var(--sp-3);align-items:center;padding:var(--sp-2);border-radius:var(--r-controle);cursor:pointer;
            border:0;background:none;text-align:left;width:100%}
        .migr-cand:hover{background:var(--bg3)}
        .migr-cand[aria-pressed="true"]{background:var(--bg3);box-shadow:inset 0 0 0 2px var(--accent)}
        .migr-cand img{width:44px;height:62px;object-fit:cover;border-radius:var(--carte-rayon-mini);flex:0 0 auto;background:var(--bg4)}
        .migr-cand-txt{flex:1 1 auto;min-width:0}
        .migr-cand-txt{display:grid;gap:2px}
        .migr-cand-titre{font-size:var(--t-m);font-weight:600;color:var(--text);line-height:1.3;overflow-wrap:anywhere}
        .migr-cand-meta{font-size:var(--t-s);color:var(--text2)}
        .migr-score{flex:0 0 auto;font-size:var(--t-xs);font-weight:600;padding:4px 10px;border-radius:var(--r-pastille);
            background:var(--bg4);color:var(--text2)}
        .migr-score.bon{background:var(--fond-vert);color:var(--green-text)}
        .migr-score.moyen{background:var(--fond-ambre);color:var(--amber-text)}
        .migr-garder{display:flex;flex-wrap:wrap;gap:8px 16px;margin:14px 0 4px}
        .migr-garder label{display:flex;align-items:center;gap:6px;font-size:var(--t-s);color:var(--text2);cursor:pointer}
        .migr-sect{font-size:var(--t-m);font-weight:700;color:var(--text);margin:16px 0 6px}
        @media (hover:none){.migr-garder{gap:0 var(--sp-4)} .migr-garder.migr-garder label{min-height:44px}}
        .migr-avert{font-size:var(--t-s);line-height:1.5;color:var(--amber-text);background:var(--fond-ambre);
            border-radius:9px;padding:9px 11px;margin-top:12px}
        .migr-vide{font-size:var(--t-s);color:var(--text2);line-height:1.55;padding:6px 0}`);
    }

    function veiler() {
        styles();
        // DS-04 : la fenêtre commune — nom tenu à jour, focus, Échap, retour.
        return window.MH.fenetre('', { classe: 'migr-modal', titre: 'Changer de source' });
    }

    /**
     * Ouvre le parcours de migration.
     * @param {string} source   source actuelle (souvent celle qui ne répond plus)
     * @param {string} mangaId  identifiant sur cette source
     * @param {string} [titre]  titre connu — sert de point d'appui à la recherche
     */
    async function ouvrirMigration(source, mangaId, titre) {
        if (!window.API?.isLoggedIn?.()) {
            window.MH?.toast?.('Connecte-toi pour changer une série de source');
            return;
        }
        const { boite, fermer } = veiler();
        boite.innerHTML = `<div class="mh-modal-title">Changer de source</div>
            <div class="migr-sub" role="status">Recherche sur les autres sources…</div>`;

        let data;
        try {
            data = await window.API.migrate.candidats(source, mangaId, titre);
        } catch (e) {
            boite.innerHTML = `<div class="mh-modal-title">Recherche impossible</div>
                <div class="migr-vide">${esc(e.message || 'Recherche impossible.')}</div>
                <div class="mh-modal-actions"><button class="mh-modal-btn primary" data-act="close">Fermer</button></div>`;
            boite.querySelector('[data-act="close"]').addEventListener('click', fermer);
            return;
        }

        const candidats = data.candidats || [];
        if (!candidats.length) {
            // Dire QUE rien n'a été trouvé, et sur combien de sources : sans le
            // second chiffre, l'utilisateur ne sait pas si la recherche a eu lieu.
            boite.innerHTML = `<div class="mh-modal-title">Introuvable ailleurs</div>
                <div class="migr-vide">« ${esc(data.reference?.titre || mangaId)} » n’est sur aucune des autres sources qui ont répondu.<br>
                    Réessaie plus tard : une source en panne n’apparaît pas ici.</div>
                <div class="mh-modal-actions"><button class="mh-modal-btn primary" data-act="close">Fermer</button></div>`;
            boite.querySelector('[data-act="close"]').addEventListener('click', fermer);
            return;
        }

        const ref = data.reference || {};
        boite.innerHTML = `
            <div class="mh-modal-title">Changer de source</div>
            <div class="migr-sub">${esc(ref.titre || mangaId)}${ref.source || source ? ` · ${esc(nomDe(ref.source || source))}` : ''} · ${
    ref.chapitresLus ? accord(ref.chapitresLus, 'chapitre lu', 'chapitres lus') : 'aucun chapitre lu'}</div>

            <div class="migr-sect">Où continuer ?</div>
            <div class="migr-liste" role="group" aria-label="Sources candidates">
                ${candidats.map((c, i) => `
                    <button type="button" class="migr-cand" data-i="${i}" aria-pressed="false">
                        <img src="${esc(window.MH.cover(c.cover, window.MH.placeholderCover(c.id)))}" alt="" loading="lazy" data-repli="${esc(window.MH.placeholderCover(c.id))}">
                        <span class="migr-cand-txt">
                            <span class="migr-cand-titre">${esc(c.titre)}</span>
                            <span class="migr-cand-meta">${esc(c.sourceNom || c.source)}${
    c.chapitres ? ` · ${esc(c.chapitres)} ch.` : ''}${c.annee ? ` · ${esc(c.annee)}` : ''}</span>
                        </span>
                        <span class="migr-score ${rapproche(c.score)[1]}">${rapproche(c.score)[0]}</span>
                    </button>`).join('')}
            </div>

            <div class="migr-sect">Ce que tu emportes</div>
            <div class="migr-garder">
                ${ELEMENTS.map(e => `<label><input type="checkbox" value="${e.cle}" checked> ${esc(e.label)}</label>`).join('')}
            </div>

            <div class="mh-modal-actions">
                <button class="mh-modal-btn ghost" data-act="cancel">Annuler</button>
                <button class="mh-modal-btn primary" data-act="ok" disabled>Changer</button>
            </div>`;

        // Aucun candidat n'est présélectionné : le bouton reste inerte tant
        // qu'un choix n'a pas été fait, à dessein.
        let choisi = null;
        const btnOk = boite.querySelector('[data-act="ok"]');
        boite.querySelectorAll('.migr-cand').forEach(btn => {
            btn.addEventListener('click', () => {
                boite.querySelectorAll('.migr-cand').forEach(b => b.setAttribute('aria-pressed', 'false'));
                btn.setAttribute('aria-pressed', 'true');
                choisi = candidats[Number(btn.dataset.i)];
                btnOk.disabled = false;
            });
        });

        boite.querySelector('[data-act="cancel"]').addEventListener('click', fermer);
        btnOk.addEventListener('click', async () => {
            if (!choisi) return;
            const conserver = [...boite.querySelectorAll('.migr-garder input:checked')].map(i => i.value);
            if (!conserver.length) { window.MH?.toast?.('Coche au moins un élément à conserver'); return; }

            btnOk.disabled = true;
            btnOk.textContent = 'Un instant…';
            try {
                const r = await window.API.migrate.lancer({
                    de: { source: ref.source || source, mangaId },
                    vers: { source: choisi.source, mangaId: choisi.id, titre: choisi.titre, cover: choisi.cover },
                    conserver,
                });
                fermer();
                annoncerSucces(r, choisi);
            } catch (e) {
                btnOk.disabled = false;
                btnOk.textContent = 'Changer';
                const av = boite.querySelector('.migr-avert') || document.createElement('div');
                av.className = 'migr-avert';
                av.textContent = e.message || 'Le changement n’a pas pu se faire.';
                boite.querySelector('.mh-modal-actions').before(av);
            }
        });
    }

    // Le compte rendu porte ce qui n'a PAS pu être reporté, et le moyen de
    // revenir en arrière. Un simple « migré ✓ » cacherait les deux.
    function annoncerSucces(r, choisi) {
        const { boite, fermer } = veiler();
        const absents = r.chapitresAbsents || [];
        boite.innerHTML = `
            <div class="mh-modal-title">C’est fait</div>
            <div class="migr-vide">
                « ${esc(choisi.titre)} » se lit maintenant sur ${esc(choisi.sourceNom || choisi.source)}.<br>
                ${r.chapitresReportes ? accord(r.chapitresReportes, 'chapitre lu retrouvé.', 'chapitres lus retrouvés.') : 'Aucun chapitre lu à retrouver.'}
            </div>
            ${absents.length ? `<div class="migr-avert">
                ${accord(absents.length, 'chapitre lu n’existe pas ici', 'chapitres lus n’existent pas ici')} :
                ${esc(absents.slice(0, 8).join(', '))}${absents.length > 8 ? '…' : ''}.</div>` : ''}
            ${r.signetsPerdus ? `<div class="migr-avert">${accord(r.signetsPerdus, 'signet n’a pas pu suivre', 'signets n’ont pas pu suivre')} : leur chapitre n’est pas sur la nouvelle source.</div>` : ''}
            <div class="mh-modal-actions">
                <button class="mh-modal-btn ghost" data-act="annuler">Revenir en arrière</button>
                <button class="mh-modal-btn primary" data-act="close">Terminé</button>
            </div>`;

        boite.querySelector('[data-act="close"]').addEventListener('click', () => {
            fermer();
            setTimeout(() => window.location.reload(), 180);
        });
        boite.querySelector('[data-act="annuler"]').addEventListener('click', async (e) => {
            e.target.disabled = true;
            try {
                await window.API.migrate.annuler(r.id);
                window.MH?.toast?.('Tout est revenu à sa place');
                fermer();
                setTimeout(() => window.location.reload(), 180);
            } catch (err) {
                e.target.disabled = false;
                window.MH?.toastErreur?.(err, { quoi: 'Annulation impossible.' });
            }
        });
    }

    // ── Migration en masse ─────────────────────────────────
    // Quand une source meurt, ce sont des dizaines de séries à déménager : les
    // faire une par une n'est pas une option. On cherche la correspondance de
    // chacune, on présente TOUT dans une liste relue par l'utilisateur, puis on
    // migre. Fidèle au parti pris n°1 : seules les correspondances quasi
    // certaines (même titre) arrivent cochées ; les autres
    // attendent un choix explicite dans leur liste déroulante.
    // Le seuil valait 85, que le score n'atteint jamais sans année ni nombre de
    // chapitres de référence : rien n'arrivait coché.
    const SEUIL_AUTO = MEME_TITRE;

    async function migrerEnMasse(series, { sourceCible = '' } = {}) {
        if (!series?.length) return;
        const { boite, fermer } = veiler();
        boite.classList.add('migr-masse');
        const sources = await window.API.sources.list().catch(() => []);
        boite.innerHTML = `
            <div class="mh-modal-title">Changer ${accord(series.length, 'série', 'séries')} de source</div>
            <div class="migr-sub">Choisis où les chercher, puis relis les correspondances avant de lancer.</div>
            <label class="migr-cible">Vers
                <select id="migrCible">
                    <option value="">la source où le titre correspond le mieux</option>
                    ${sources.map(x => `<option value="${esc(x.id)}" ${x.id === sourceCible ? 'selected' : ''}>${esc(x.name || x.id)}</option>`).join('')}
                </select>
            </label>
            <div class="mh-modal-actions">
                <button class="mh-modal-btn ghost" data-act="cancel">Annuler</button>
                <button class="mh-modal-btn primary" data-act="go">Chercher les correspondances</button>
            </div>`;
        boite.querySelector('[data-act="cancel"]').addEventListener('click', fermer);
        boite.querySelector('[data-act="go"]').addEventListener('click', () => chercher(boite.querySelector('#migrCible').value));

        async function chercher(cible) {
            boite.innerHTML = `<div class="mh-modal-title">Recherche des correspondances</div>
                <div class="migr-sub" id="migrAvance">0 / ${series.length}</div>
                <div class="migr-barre"><span id="migrBarre"></span></div>`;
            const lignes = new Array(series.length);
            let faits = 0, i = 0;
            const travail = async () => {
                while (i < series.length) {
                    const k = i++;
                    const x = series[k];
                    try {
                        const d = await window.API.migrate.candidats(x.source, x.mangaId, x.titre);
                        let c = (d.candidats || []);
                        if (cible) c = c.filter(y => y.source === cible);
                        lignes[k] = { x, candidats: c.slice(0, 6) };
                    } catch (e) { lignes[k] = { x, candidats: [], erreur: e.message }; }
                    faits++;
                    const av = boite.querySelector('#migrAvance'); if (av) av.textContent = `${faits} / ${series.length}`;
                    const b = boite.querySelector('#migrBarre'); if (b) b.style.width = (faits / series.length * 100) + '%';
                }
            };
            // Deux à la fois : chaque recherche interroge toutes les sources.
            await Promise.all([travail(), travail()]);
            relire(lignes);
        }

        function relire(lignes) {
            const auto = (l) => l.candidats[0] && l.candidats[0].score >= SEUIL_AUTO;
            boite.innerHTML = `
                <div class="mh-modal-title">Relis avant de changer</div>
                <div class="migr-sub">${lignes.filter(auto).length ? accord(lignes.filter(auto).length, 'série a le même titre ailleurs, elle est cochée.', 'séries ont le même titre ailleurs, elles sont cochées.') : 'Aucun titre identique ailleurs.'}
                    Choisis pour les autres, ou laisse-les.</div>
                <div class="migr-revue">${lignes.map((l, k) => `
                    <div class="migr-ligne${l.candidats.length ? '' : ' vide'}">
                        <input type="checkbox" data-k="${k}" ${auto(l) ? 'checked' : ''} ${l.candidats.length ? '' : 'disabled'} aria-label="Changer ${esc(l.x.titre)} de source">
                        <span class="migr-ligne-titre" title="${esc(l.x.titre)}">${esc(l.x.titre)}<small>${esc(window.MH?.sourceName?.(l.x.source) || l.x.source || '')}</small></span>
                        ${l.candidats.length ? `<select data-sel="${k}" aria-label="Correspondance pour ${esc(l.x.titre)}">
                            ${auto(l) ? '' : '<option value="">— choisir —</option>'}
                            ${l.candidats.map((c, j) => `<option value="${j}">${esc(c.sourceNom || c.source)} · ${esc(c.titre)}</option>`).join('')}
                        </select>` : `<span class="migr-rien">${esc(l.erreur || 'Introuvable ailleurs')}</span>`}
                    </div>`).join('')}</div>
                <div class="migr-garder">${ELEMENTS.map(e => `<label><input type="checkbox" value="${e.cle}" checked> ${esc(e.label)}</label>`).join('')}</div>
                <div class="mh-modal-actions">
                    <button class="mh-modal-btn ghost" data-act="cancel">Annuler</button>
                    <button class="mh-modal-btn primary" data-act="ok">Changer</button>
                </div>`;
            const btnOk = boite.querySelector('[data-act="ok"]');
            const compter = () => {
                const n = [...boite.querySelectorAll('.migr-ligne input[data-k]:checked')]
                    .filter(cb => boite.querySelector(`[data-sel="${cb.dataset.k}"]`)?.value !== '').length;
                btnOk.textContent = n ? `Changer ${accord(n, 'série', 'séries')}` : 'Changer';
                btnOk.disabled = !n;
            };
            boite.querySelectorAll('[data-sel]').forEach(sel => sel.addEventListener('change', () => {
                const cb = boite.querySelector(`input[data-k="${sel.dataset.sel}"]`);
                if (cb && sel.value !== '') cb.checked = true;
                compter();
            }));
            boite.querySelectorAll('.migr-ligne input[data-k]').forEach(cb => cb.addEventListener('change', compter));
            boite.querySelector('[data-act="cancel"]').addEventListener('click', fermer);
            compter();
            btnOk.addEventListener('click', () => lancer(lignes));
        }

        async function lancer(lignes) {
            const conserver = [...boite.querySelectorAll('.migr-garder input:checked')].map(x => x.value);
            if (!conserver.length) { window.MH?.toast?.('Coche au moins un élément à conserver'); return; }
            const aFaire = [...boite.querySelectorAll('.migr-ligne input[data-k]:checked')].map(cb => {
                const k = +cb.dataset.k, v = boite.querySelector(`[data-sel="${k}"]`)?.value;
                return v === '' || v == null ? null : { l: lignes[k], c: lignes[k].candidats[+v] };
            }).filter(Boolean);
            boite.innerHTML = `<div class="mh-modal-title">Changement en cours</div>
                <div class="migr-sub" id="migrAvance">0 / ${aFaire.length}</div>
                <div class="migr-barre"><span id="migrBarre"></span></div>`;
            const ok = [], ko = [];
            for (const [n, { l, c }] of aFaire.entries()) {
                try {
                    await window.API.migrate.lancer({
                        de: { source: l.x.source, mangaId: l.x.mangaId },
                        vers: { source: c.source, mangaId: c.id, titre: c.titre, cover: c.cover },
                        conserver,
                    });
                    ok.push(l.x.titre);
                } catch (e) { ko.push(`${l.x.titre} — ${e.message || 'échec'}`); }
                const av = boite.querySelector('#migrAvance'); if (av) av.textContent = `${n + 1} / ${aFaire.length}`;
                const b = boite.querySelector('#migrBarre'); if (b) b.style.width = ((n + 1) / aFaire.length * 100) + '%';
            }
            boite.innerHTML = `<div class="mh-modal-title">${ok.length ? accord(ok.length, 'série a changé de source', 'séries ont changé de source') : 'Les séries gardent leur source'}</div>
                ${ko.length ? `<div class="migr-avert">${accord(ko.length, 'série n’a pas pu changer', 'séries n’ont pas pu changer')} :<br>${ko.slice(0, 8).map(esc).join('<br>')}</div>` : ''}
                <div class="migr-vide">Pendant sept jours, tu peux revenir en arrière depuis ta bibliothèque.</div>
                <div class="mh-modal-actions"><button class="mh-modal-btn primary" data-act="close">Terminé</button></div>`;
            boite.querySelector('[data-act="close"]').addEventListener('click', () => { fermer(); setTimeout(() => window.location.reload(), 150); });
        }
    }

    window.MH = window.MH || {};
    window.MH.ouvrirMigration = ouvrirMigration;
    window.MH.migrerEnMasse = migrerEnMasse;
})();
