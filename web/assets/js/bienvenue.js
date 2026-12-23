// ============================================================
// bienvenue.js — assistant de premier lancement (HUB-01)
// ------------------------------------------------------------
// Six étapes, une à la fois : langue, thème, sources, import, sauvegarde,
// téléphone. Chacune s'applique tout de suite (rien à « valider » à la fin)
// et chacune peut être passée. L'étape atteinte est retenue : quitter la page
// puis revenir reprend au même endroit.
//
// Rien n'est refait ici : chaque étape pilote le module qui fait déjà le
// travail ailleurs (MH.setLang, Theme.set, MH.setSourceDisabled,
// import-listes.js, MH.sauvegardeChiffree.exporter, appairage.js).
// ============================================================
(function () {
    'use strict';
    const CLE = 'inko_bienvenue';
    const ETAPES = [
        { id: 'langue', titre: 'Langue' },
        { id: 'theme', titre: 'Thème' },
        { id: 'sources', titre: 'Sources' },
        { id: 'import', titre: 'Importer' },
        { id: 'sauvegarde', titre: 'Sauvegarde' },
        { id: 'appareil', titre: 'Téléphone' },
        { id: 'fin', titre: 'Terminé' },
    ];

    function lireEtat() {
        try {
            const e = JSON.parse(localStorage.getItem(CLE) || '{}');
            return { etape: Number.isInteger(e.etape) ? e.etape : 0, vues: Array.isArray(e.vues) ? e.vues : [], fini: !!e.fini };
        } catch (e) { return { etape: 0, vues: [], fini: false }; }
    }
    function ecrireEtat(e) {
        try { localStorage.setItem(CLE, JSON.stringify(e)); } catch (err) { /* stockage fermé : on continue sans reprise */ }
    }

    function init() {
        window.MH.initPage('');
        const carte = document.getElementById('bvCarte');
        const liste = document.getElementById('bvEtapes');
        if (!carte || !liste) return;
        const sections = [...carte.querySelectorAll('.bv-etape')];
        const prec = document.getElementById('bvPrec');
        const passer = document.getElementById('bvPasser');
        const suiv = document.getElementById('bvSuiv');
        const etat = lireEtat();
        // Une fois l'assistant terminé, le rouvrir le reprend au début.
        let i = etat.fini ? 0 : Math.min(Math.max(etat.etape, 0), ETAPES.length - 1);

        // La fin n'est pas une étape : le fil n'en montre que six.
        liste.innerHTML = window.MH.html`${ETAPES.slice(0, -1).map((e, n) => window.MH.html`<li><button type="button" data-aller="${n}"><span class="as-nom">${e.titre}</span></button></li>`)}`.toString();
        carte.querySelectorAll('[data-icone]').forEach((s) => { s.innerHTML = window.MH.icon(/** @type {HTMLElement} */ (s).dataset.icone, 22); });

        function montrer(n, { focus = true } = {}) {
            i = Math.min(Math.max(n, 0), ETAPES.length - 1);
            sections.forEach((s, k) => { s.hidden = k !== i; });
            liste.querySelectorAll('li').forEach((li, k) => {
                const b = li.querySelector('button');
                if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
                li.classList.toggle('fait', k < i || etat.vues.includes(ETAPES[k].id));
            });
            const fin = ETAPES[i].id === 'fin';
            prec.hidden = i === 0;
            passer.hidden = fin;
            suiv.hidden = fin;
            suiv.textContent = i === ETAPES.length - 2 ? 'Terminer' : 'Suivant';
            etat.etape = i;
            if (fin) etat.fini = true;
            ecrireEtat(etat);
            if (ETAPES[i].id === 'sources') chargerSources();
            if (!focus) return;
            scrollTo({ top: 0, behavior: 'instant' });
            sections[i].querySelector('h2')?.focus({ preventScroll: true });
        }
        function avancer(vue) {
            if (vue && !etat.vues.includes(ETAPES[i].id)) etat.vues.push(ETAPES[i].id);
            montrer(i + 1);
        }

        carte.addEventListener('submit', (e) => { e.preventDefault(); avancer(true); });
        passer.addEventListener('click', () => avancer(false));
        prec.addEventListener('click', () => montrer(i - 1));
        liste.addEventListener('click', (e) => {
            const b = e.target.closest('[data-aller]');
            if (b) montrer(+b.dataset.aller);
        });

        // ── Langue ──
        const langue = (() => { try { return localStorage.getItem('inko_lang') || 'fr'; } catch (e) { return 'fr'; } })();
        cocher('bvLangue', carte.querySelector(`input[name="bvLangue"][value="${CSS.escape(langue)}"]`) ? langue : 'fr');
        carte.querySelectorAll('input[name="bvLangue"]').forEach((r) => r.addEventListener('change', () => window.MH.setLang?.(r.value)));

        // ── Thème ──
        cocher('bvTheme', window.Theme?.current?.() || 'auto');
        carte.querySelectorAll('input[name="bvTheme"]').forEach((r) => r.addEventListener('change', () => window.Theme?.set?.(r.value)));

        // ── Sauvegarde ──
        document.getElementById('bvSauvegarder')?.addEventListener('click', async (e) => {
            const b = /** @type {HTMLButtonElement} */ (e.currentTarget);
            b.disabled = true;
            try { await window.MH.sauvegardeChiffree?.exporter(); } finally { b.disabled = false; }
        });

        // ── Téléphone ── sur le téléphone, on connecte un PC, et l'inverse.
        if (window.INKO_MOI_LOCAL) {
            document.getElementById('bvSurPc').hidden = true;
            document.getElementById('bvSurTel').hidden = false;
            document.getElementById('bvLierPc')?.addEventListener('click', () => window.INKO_changerHub?.());
        }

        montrer(i, { focus: false });
    }

    function cocher(nom, valeur) {
        const r = /** @type {HTMLInputElement|null} */ (document.querySelector(`input[name="${nom}"][value="${valeur}"]`));
        if (r) r.checked = true;
    }

    // ── Sources ──
    let sourcesChargees = false;
    async function chargerSources() {
        if (sourcesChargees) return;
        sourcesChargees = true;
        const zone = document.getElementById('bvSources');
        if (!zone) return;
        const esc = window.MH.esc;
        let sources = [];
        try {
            await (window.API?.ready || Promise.resolve());
            sources = (await window.API.sources.list()) || [];
        } catch (e) {
            sourcesChargees = false;
            zone.removeAttribute('aria-busy');
            zone.innerHTML = '<p>Impossible de lire la liste des sources.</p><button type="button" class="btn btn-secondary btn-sm" data-reessayer>Réessayer</button>';
            zone.querySelector('[data-reessayer]').addEventListener('click', chargerSources);
            return;
        }
        zone.removeAttribute('aria-busy');
        if (!sources.length) {
            zone.replaceChildren(window.MH.etatVide({ icone: 'puzzle', titre: 'Aucune source installée pour l’instant.', niveau: 3, densite: 'compact',
                actions: [{ libelle: 'Ajouter des sources', href: 'sources.html' }] }));
            return;
        }
        const texte = (s) => s.type === 'novel' || s.type === 'book';
        zone.innerHTML = '<ul class="bv-liste-sources">' + sources.map((s) => `<li><label>`
            + `<span class="source-icon" style="--source-h:${window.MHSourceActuelle.teinte(s.name || s.id)}" aria-hidden="true">${esc((s.name || s.id)[0].toUpperCase())}</span>`
            + `<span class="bv-src-nom">${esc(s.name || s.id)}<small>${texte(s) ? 'Romans' : 'Mangas'}${s.lang ? ' · ' + esc(window.MHSourceActuelle.langue(s.lang)) : ''}</small></span>`
            + `<input type="checkbox" class="bascule" data-source="${esc(s.id)}" ${window.MH.isSourceEnabled(s.id) ? 'checked' : ''}>`
            + `</label></li>`).join('') + '</ul>';
        zone.querySelectorAll('input[data-source]').forEach((c) => c.addEventListener('change', () => {
            const box = /** @type {HTMLInputElement} */ (c);
            const actives = zone.querySelectorAll('input[data-source]:checked').length;
            // Au moins une source : sans elle, ni catalogue ni recherche.
            if (!box.checked && actives === 0) {
                box.checked = true;
                window.MH.toast?.('Garde au moins une source');
                return;
            }
            window.MH.setSourceDisabled(box.dataset.source, !box.checked);
            if (!box.checked && window.API.sources.current === box.dataset.source) {
                const autre = sources.find((s) => s.id !== box.dataset.source && window.MH.isSourceEnabled(s.id));
                if (autre) window.API.sources.current = autre.id;
            }
        }));
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
