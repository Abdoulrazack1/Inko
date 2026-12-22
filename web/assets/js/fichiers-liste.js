// ============================================================
// fichiers-liste.js — tes fichiers, montrés comme une bibliothèque (UXD-66)
// ------------------------------------------------------------
// Une rangée par fichier, avec trois boutons chacune, faisait de vingt tomes un
// tableau. Ici chaque livre est sa couverture : on la touche, il s'ouvre. Le
// reste (fiche, liseuse, suppression) est derrière « ⋯ ».
//
// Une série tient en une carte ; elle s'ouvre comme un dossier, avec sa propre
// adresse, et le retour du navigateur en sort.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;
    const CLE_AVANCEMENT = 'inko_lr_progress_v1';   // écrit par localreader.js
    const FILTRE_DES = 12;   // en dessous, on voit tout d'un coup d'œil

    const plier = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    // FMT-02 : la couverture d'un fichier de dossier surveillé est servie par le hub.
    const urlCouverture = (c) => (c && c.startsWith('/api/') ? window.API.base + c.slice(4) : c);
    function fmtSize(n) {
        n = +n || 0;
        const dire = (v, chiffres) => v.toLocaleString(MH.locale?.() || 'fr-FR', { maximumFractionDigits: chiffres });
        if (n < 1024) return n + ' o';
        if (n < 1048576) return dire(n / 1024, 0) + ' Ko';
        if (n < 1073741824) return dire(n / 1048576, 1) + ' Mo';
        return dire(n / 1073741824, 2) + ' Go';
    }

    // ── Regroupement en séries (audit AMEL-104) ──────────────
    // À l'AFFICHAGE seulement : le stockage reste un fichier = une entrée. Un
    // mauvais regroupement n'abîme donc rien.
    function grouper(items) {
        const series = new Map(), seuls = [];
        for (const it of items) {
            // FMT-03 : la série déclarée par le fichier passe avant le nom.
            const m = it.meta || {}, rang = parseFloat(m.tome || m.numero);
            const c = m.serie && Number.isFinite(rang) ? { nom: m.serie, tome: rang } : MH.importLot.cleSerie(it.title);
            if (!c) { seuls.push(it); continue; }
            const k = c.nom.toLowerCase();
            if (!series.has(k)) series.set(k, { cle: k, nom: c.nom, tomes: [] });
            series.get(k).tomes.push({ ...it, tome: c.tome });
        }
        // Un seul tome ne fait pas une série.
        for (const [k, s] of [...series]) {
            if (s.tomes.length < 2) { seuls.push(...s.tomes); series.delete(k); } else s.tomes.sort((a, b) => a.tome - b.tome);
        }
        return { series: [...series.values()], seuls };
    }

    /** Où l'on en est dans un fichier, de 0 à 1 ; 0 s'il n'a pas été ouvert. */
    function part(p) {
        if (!p || !(p.total > 0)) return 0;
        const v = p.mode === 'epub' ? ((p.chapter || 0) + (p.pct || 0) / 100) / p.total : ((p.page || 0) + 1) / p.total;
        return Math.max(0, Math.min(1, v));
    }
    function avancements() { try { return JSON.parse(localStorage.getItem(CLE_AVANCEMENT) || '{}') || {}; } catch (e) { return {}; } }
    const lien = (it) => `localreader.html?id=${encodeURIComponent(it.id)}&type=${encodeURIComponent(it.type)}`;
    const quand = (it, lus) => Math.max(new Date(it.createdAt || 0).getTime() || 0, lus[it.id]?.at || 0);

    // Un fichier sans image garde une vraie couverture : son titre, bien composé.
    const couverture = (it, titre) => (it.cover
        ? MH.html`<img src="${urlCouverture(it.cover)}" alt="" loading="lazy" decoding="async">`
        : MH.html`<span class="im-nue"><b>${titre}</b><i>${it.type}</i></span>`);
    const jauge = (v) => (v > 0 && v < 0.98 ? MH.html`<span class="im-avance"><i style="width:${Math.round(v * 100)}%"></i></span>` : '');
    const etatDe = (v) => (v >= 0.98 ? 'Lu' : v > 0 ? `${Math.max(1, Math.round(v * 100))} % lu` : '');

    function carteFichier(it, lus, tome) {
        const v = part(lus[it.id]), nom = tome ? `Tome ${it.tome}` : it.title, m = it.meta || {};
        const auteurs = (m.auteurs || []).slice(0, 2).join(', '), genres = (m.genres || []).slice(0, 2).join(', ');
        const infos = tome ? '' : [auteurs, genres].filter(Boolean).join(' · ');
        return MH.html`<li class="im-item" data-id="${it.id}">
            <a class="im-cover" href="${lien(it)}" tabindex="-1" aria-hidden="true">${couverture(it, nom)}${jauge(v)}</a>
            <div class="im-meta">
                <a class="im-title" href="${lien(it)}">${nom}</a>
                ${infos ? MH.html`<span class="im-infos">${infos}</span>` : ''}
                <span class="im-sub">${[etatDe(v), it.type.toUpperCase(), fmtSize(it.size)].filter(Boolean).slice(0, 2).join(' · ')}</span>
            </div>
            <button type="button" class="df-plus" data-plus="${it.id}" aria-haspopup="menu" aria-label="${`Autres actions pour ${it.title}`}">${MH.brut(MH.icon('points', 18))}</button></li>`;
    }
    function carteSerie(s, lus) {
        const suivant = s.tomes.find((t) => part(lus[t.id]) < 0.98) || s.tomes[0];
        const finis = s.tomes.filter((t) => part(lus[t.id]) >= 0.98).length;
        const adresse = '#serie=' + encodeURIComponent(s.cle);
        return MH.html`<li class="im-item im-pile" data-serie="${s.cle}">
            <a class="im-cover" href="${adresse}" tabindex="-1" aria-hidden="true">${couverture(suivant, s.nom)}</a>
            <div class="im-meta">
                <a class="im-title" href="${adresse}">${s.nom}</a>
                <span class="im-sub">${s.tomes.length} tomes${finis ? ` · ${finis} lu${finis > 1 ? 's' : ''}` : ''}</span>
            </div></li>`;
    }

    /**
     * @param {{ zone: HTMLElement, actions: { fiche: (it: any) => void, supprimer: (it: any) => void, recharger: () => void } }} o
     * @returns {{ peindre: (items: any[], quota: any) => void }}
     */
    function creer({ zone, actions }) {
        let items = [], quota = null, filtre = '';
        const serieOuverte = (series) => {
            const m = /^#serie=(.+)$/.exec(location.hash);
            if (!m) return null;
            let cle = m[1];
            try { cle = decodeURIComponent(cle); } catch (e) { /* adresse abîmée : aucune série ne correspondra */ }
            return series.find((s) => s.cle === cle) || null;
        };

        function grille() {
            const lus = avancements(), { series, seuls } = grouper(items), ouverte = serieOuverte(series);
            const q = plier(filtre.trim());
            const convient = (it) => !q || plier([it.title, it.meta?.serie, ...(it.meta?.auteurs || [])].join(' ')).includes(q);
            const liste = zone.querySelector('.im-grille');
            let cartes;
            if (ouverte) cartes = ouverte.tomes.map((t) => carteFichier(t, lus, true));
            else {
                // Le dernier livre ouvert ou ajouté d'abord : c'est lui qu'on vient chercher.
                cartes = [...series.filter((s) => !q || plier(s.nom).includes(q) || s.tomes.some(convient)).map((s) => ({ t: Math.max(...s.tomes.map((x) => quand(x, lus))), h: () => carteSerie(s, lus) })),
                    ...seuls.filter(convient).map((it) => ({ t: quand(it, lus), h: () => carteFichier(it, lus, false) }))]
                    .sort((a, b) => b.t - a.t).map((x) => x.h());
            }
            liste.innerHTML = MH.html`${cartes}`;
            zone.querySelector('.im-rien').hidden = cartes.length > 0;
            return ouverte;
        }

        function peindre(nouveaux, nouveauQuota) {
            if (nouveaux) { items = nouveaux; quota = nouveauQuota; }
            const ouverte = serieOuverte(grouper(items).series);
            const n = ouverte ? ouverte.tomes.length : items.length;
            const pct = quota && quota.total ? Math.min(100, Math.round((quota.utilise / quota.total) * 100)) : 0;
            document.body.classList.toggle('im-dossier-ouvert', !!ouverte);
            zone.innerHTML = MH.html`
                <div class="im-tete">
                    ${ouverte ? MH.html`<a class="im-retour" href="#" aria-label="Tous mes fichiers">${MH.brut(MH.icon('chevron', 18))}</a>` : ''}
                    <div class="im-titre">${ouverte ? MH.html`<h1>${ouverte.nom}</h1>` : MH.html`<h2>${`${n} fichier${n > 1 ? 's' : ''}`}</h2>`}
                        ${ouverte ? MH.html`<span class="im-compte">${n} tomes</span>`
        : quota ? MH.html`<span class="im-compte" id="imQuotaTxt">${`${fmtSize(quota.utilise)} sur ${fmtSize(quota.total)}`}</span>` : ''}</div>
                    ${!ouverte && items.length > FILTRE_DES ? MH.html`<input type="search" class="champ im-filtre" id="imFiltre" placeholder="Chercher" aria-label="Chercher dans mes fichiers" value="${filtre}">` : ''}
                    <button type="button" class="btn btn-ghost btn-sm" id="imLot">Exporter ou renommer</button>
                </div>
                <div class="${`im-quota${pct >= 85 && !ouverte ? ' im-quota-warn' : ''}`}" id="imQuota"><i style="width:${ouverte ? 0 : pct}%"></i></div>
                <ul class="im-grille"></ul>
                <p class="im-rien" hidden>Aucun fichier ne correspond.</p>`;
            grille();
        }

        async function menu(btn, it) {
            try { await MH.charger('assets/js/menu-contexte.js'); } catch (e) { MH.toastErreur(e); return; }
            const r = btn.getBoundingClientRect();
            MH.menuContexte({
                titre: it.title, x: r.right, y: r.bottom, declencheur: btn,
                entrees: [
                    { ico: 'crayon', libelle: 'Fiche', act: () => actions.fiche(it) },
                    { ico: 'envoi', libelle: 'Envoyer à ma liseuse', act: async () => {   // INT-06
                        try { await MH.charger('assets/js/liseuse.js'); await MH.liseuse.importe(it); } catch (e) { MH.toastErreur(e); }
                    } },
                    // Un fichier de dossier surveillé reviendrait au prochain passage.
                    ...(it.dossier ? [] : [null, { ico: 'corbeille', libelle: 'Supprimer', danger: true, act: () => actions.supprimer(it) }]),
                ],
            });
        }

        zone.addEventListener('click', (e) => {
            const cible = /** @type {HTMLElement} */ (e.target);
            const plus = /** @type {HTMLElement|null} */ (cible.closest('[data-plus]'));
            if (plus) { const it = items.find((x) => String(x.id) === plus.dataset.plus); if (it) menu(plus, it); return; }
            if (cible.closest('#imLot')) {
                const ouverte = serieOuverte(grouper(items).series);
                MH.importLot.ouvrir(ouverte ? items.filter((x) => ouverte.tomes.some((t) => t.id === x.id)) : items, { surChangement: actions.recharger });
            }
        });
        zone.addEventListener('input', (e) => {
            const champ = /** @type {HTMLInputElement} */ (e.target);
            if (champ.id === 'imFiltre') { filtre = champ.value; grille(); }
        });
        // Au téléphone, le retour du haut sort d'abord de la série.
        MH.navigation.remonter = () => {
            if (!/^#serie=/.test(location.hash)) return false;
            location.hash = '';
            return true;
        };
        window.addEventListener('hashchange', () => { if (items.length) { peindre(); window.scrollTo({ top: 0, behavior: 'instant' }); } });
        return { peindre };
    }

    MH.fichiersListe = { creer, grouper, part, urlCouverture, fmtSize };
})();
