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
    const CLE_AVANCEMENT = 'inko_lr_progress_v1';   // écrit par positions-fichiers.js
    const FILTRE_DES = 12;   // en dessous, on voit tout d'un coup d'œil

    const plier = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    // FMT-02 : la couverture d'un fichier de dossier surveillé est servie par le hub.
    const urlCouverture = (c) => (c && c.startsWith('/api/') ? window.API.base + c.slice(4) : c);
    const fmtSize = (n) => MH.octets(n);
    const audio = (it) => /^(m4b|mp3)$/.test(it.type);

    // ── Regroupement en séries (audit AMEL-104) ──────────────
    // À l'AFFICHAGE seulement : le stockage reste un fichier = une entrée. Un
    // mauvais regroupement n'abîme donc rien.
    function grouper(items) {
        const series = new Map(), seuls = [];
        for (const it of items) {
            // FMT-03 : la série déclarée par le fichier passe avant le nom.
            // FMT-08 : les MP3 d'un livre audio en sont les parties. Le livre à
            // écouter reste à part du livre à lire qui porte le même nom.
            const m = it.meta || {}, partie = Boolean(m.serie && m.piste), rang = parseFloat(partie ? m.piste : m.tome || m.numero);
            const c = m.serie && Number.isFinite(rang) ? { nom: m.serie, tome: rang } : MH.importLot.cleSerie(it.title);
            if (!c) { seuls.push(it); continue; }
            const k = (partie ? 'parties|' : audio(it) ? 'audio|' : '') + c.nom.toLowerCase();
            if (!series.has(k)) series.set(k, { cle: k, nom: c.nom, tomes: [], ...(partie ? { parties: true } : {}) });
            series.get(k).tomes.push({ ...it, tome: c.tome });
        }
        // Un seul tome ne fait pas une série.
        for (const [k, s] of [...series]) {
            if (s.tomes.length < 2) { seuls.push(...s.tomes); series.delete(k); } else s.tomes.sort((a, b) => a.tome - b.tome);
            if (s.parties) s.tomes.forEach((t, i) => { t.tome = i + 1; });   // « 1003 » : disque 2, piste 3
        }
        return { series: [...series.values()], seuls };
    }

    /** Où l'on en est dans un fichier, de 0 à 1 ; 0 s'il n'a pas été ouvert. */
    function part(p) {
        if (!p || !(p.total > 0)) return 0;
        const v = p.mode === 'audio' ? (p.temps || 0) / p.total : p.mode === 'epub' ? ((p.chapter || 0) + (p.pct || 0) / 100) / p.total : ((p.page || 0) + 1) / p.total;
        return Math.max(0, Math.min(1, v));
    }
    function avancements() { try { return JSON.parse(localStorage.getItem(CLE_AVANCEMENT) || '{}') || {}; } catch (e) { return {}; } }
    const lien = (it) => window.API.local.lien(it.id, it.type);
    /** « 11 h 20 » d'un livre audio, la taille du reste. */
    const mesure = (it) => (audio(it) && it.meta?.duree ? duree(it.meta.duree) : fmtSize(it.size));
    /** « 11 h 20 », « 42 min ». */
    const duree = (s) => { const m = Math.max(1, Math.round(s / 60)), h = Math.floor(m / 60); return h ? `${h} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}` : `${m} min`; };
    const quand = (it, lus) => Math.max(new Date(it.createdAt || 0).getTime() || 0, lus[it.id]?.at || 0);

    // Un fichier sans image garde une vraie couverture : son titre, bien composé.
    // Celle d'un livre audio est carrée : elle se pose entière sur elle-même, floue (FMT-08).
    const casque = MH.html`<span class="im-casque" aria-hidden="true">${MH.brut(MH.icon('casque', 16))}</span>`;
    const couverture = (it, titre) => (!it.cover
        ? MH.html`<span class="im-nue" style="--livre-h:${teinteDe(it.meta?.serie || it.title)}"><b>${titre}</b><i>${audio(it) ? 'Audio' : it.type}</i></span>`
        : audio(it) ? MH.html`<span class="im-carree"><img class="im-flou" src="${urlCouverture(it.cover)}" alt="" loading="lazy" decoding="async"><img src="${urlCouverture(it.cover)}" alt="" loading="lazy" decoding="async"></span>${casque}`
            : MH.html`<img src="${urlCouverture(it.cover)}" alt="" loading="lazy" decoding="async">`);
    // Sans image, une reliure de toile : sa teinte vient du titre, elle ne change donc pas.
    const teinteDe = (s) => (([...String(s || '')].reduce((n, c) => (n * 31 + (c.codePointAt(0) || 0)) % 9973, 7) * 137.5) % 360).toFixed(0);
    const jauge = (v) => (v > 0 && v < 0.98 ? MH.html`<span class="im-avance"><i style="--part:${Math.round(v * 100)}%"></i></span>` : '');
    const etatDe = (v, it) => (v >= 0.98 ? (audio(it) ? 'Écouté' : 'Lu') : v > 0 ? `${Math.max(1, Math.round(v * 100))} % ${audio(it) ? 'écouté' : 'lu'}` : '');

    function carteFichier(it, lus, tome) {
        const v = part(lus[it.id]), m = it.meta || {}, nom = tome && m.piste ? m.titre || `Partie ${it.tome}` : tome ? `Tome ${it.tome}` : it.title;
        const auteurs = (m.auteurs || []).slice(0, 2).join(', '), genres = (m.genres || []).slice(0, 2).join(', ');
        const infos = tome ? '' : [auteurs, genres].filter(Boolean).join(' · ');
        return MH.html`<li class="im-item" data-id="${it.id}">
            <a class="im-cover" href="${lien(it)}" tabindex="-1" aria-hidden="true">${couverture(it, nom)}${jauge(v)}</a>
            <div class="im-meta">
                <a class="im-title" href="${lien(it)}">${nom}</a>
                ${infos ? MH.html`<span class="im-infos">${infos}</span>` : ''}
                <span class="im-sub">${[etatDe(v, it), audio(it) ? '' : it.type.toUpperCase(), mesure(it)].filter(Boolean).slice(0, 2).join(' · ')}</span>
            </div>
            <button type="button" class="df-plus" data-plus="${it.id}" aria-haspopup="menu" aria-label="${`Autres actions pour ${it.title}`}">${MH.brut(MH.icon('points', 18))}</button></li>`;
    }
    /** Un livre découpé en MP3 : une seule carte, qui reprend là où l'on en est. */
    function carteParties(s, lus) {
        const total = s.tomes.reduce((n, t) => n + (t.meta?.duree || 0), 0), it = suivante(s, lus);
        const v = total ? s.tomes.reduce((n, t) => n + part(lus[t.id]) * (t.meta?.duree || 0), 0) / total : 0;
        const auteurs = (it.meta?.auteurs || []).slice(0, 2).join(', ');
        return MH.html`<li class="im-item" data-serie="${s.cle}">
            <a class="im-cover" href="${lien(it)}" tabindex="-1" aria-hidden="true">${couverture({ ...it, cover: it.cover || s.tomes.find((t) => t.cover)?.cover }, s.nom)}${jauge(v)}</a>
            <div class="im-meta">
                <a class="im-title" href="${lien(it)}">${s.nom}</a>
                ${auteurs ? MH.html`<span class="im-infos">${auteurs}</span>` : ''}
                <span class="im-sub">${[etatDe(v, it), total ? duree(total) : `${s.tomes.length} parties`].filter(Boolean).join(' · ')}</span>
            </div>
            <button type="button" class="df-plus" data-plus-serie="${s.cle}" aria-haspopup="menu" aria-label="${`Autres actions pour ${s.nom}`}">${MH.brut(MH.icon('points', 18))}</button></li>`;
    }
    /** La partie à reprendre : la dernière écoutée si elle n'est pas finie, sinon la première qui ne l'est pas. */
    function suivante(s, lus) {
        const derniere = s.tomes.filter((t) => lus[t.id]?.at).sort((a, b) => lus[b.id].at - lus[a.id].at)[0];
        const i = derniere ? s.tomes.indexOf(derniere) : 0;
        return s.tomes.slice(i).find((t) => part(lus[t.id]) < 0.98) || s.tomes[0];
    }
    function carteSerie(s, lus) {
        if (s.parties) return carteParties(s, lus);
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
     * Ce qu'on reprend en premier : le dernier livre ouvert s'il n'est pas fini,
     * sinon le tome suivant de sa série.
     * @returns {{ it: any, v: number, serie: any } | null}
     */
    function aReprendre(items, lus) {
        const { series } = grouper(items);
        const ouverts = items.filter((it) => lus[it.id]?.at).sort((a, b) => lus[b.id].at - lus[a.id].at);
        for (const it of ouverts) {
            const serie = series.find((s) => s.tomes.some((t) => t.id === it.id)) || null;
            const v = part(lus[it.id]);
            if (v < 0.98) return { it: serie ? serie.tomes.find((t) => t.id === it.id) : it, v, serie };
            const i = serie ? serie.tomes.findIndex((t) => t.id === it.id) : -1;
            const suivant = i >= 0 ? serie.tomes.slice(i + 1).find((t) => part(lus[t.id]) < 0.98) : null;
            if (suivant) return { it: suivant, v: part(lus[suivant.id]), serie };
        }
        return null;
    }
    function carteReprise({ it, v, serie }) {
        const titre = serie ? serie.nom : it.title, img = it.cover ? urlCouverture(it.cover) : '', rang = serie?.parties ? it.meta.titre || `Partie ${it.tome}` : serie ? `Tome ${it.tome}` : '';
        const faits = [rang || (it.meta?.auteurs || []).slice(0, 2).join(', '), v > 0 ? etatDe(v, it) : 'À commencer'].filter(Boolean).join(' · ');
        return MH.html`<section class="im-reprise affiche" aria-label="Reprendre la lecture">
            ${img ? MH.html`<span class="decor" aria-hidden="true"><img src="${img}" alt=""></span>` : ''}
            <a class="im-r-couv" href="${lien(it)}" tabindex="-1" aria-hidden="true">${couverture(it, titre)}</a>
            <div class="im-r-dit"><h2>${titre}</h2><p>${faits}</p>
                ${v > 0 ? MH.html`<span class="im-r-jauge" aria-hidden="true"><i style="--part:${Math.max(2, Math.round(v * 100))}%"></i></span>` : ''}
                <a class="btn btn-primary" href="${lien(it)}">${!v ? 'Commencer' : audio(it) ? 'Continuer l’écoute' : 'Continuer la lecture'}</a></div></section>`;
    }

    /**
     * @param {{ zone: HTMLElement, reprise?: HTMLElement|null, actions: { fiche: (it: any) => void, supprimer: (it: any, livre?: any) => void, recharger: () => void } }} o
     * @returns {{ peindre: (items: any[], quota: any) => void }}
     */
    function creer({ zone, reprise = null, actions }) {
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
            if (reprise) {
                const r = aReprendre(items, avancements());
                reprise.innerHTML = r ? String(carteReprise(r)) : '';
                window.MHCouleur?.teinter(/** @type {HTMLElement} */ (reprise.firstElementChild), /** @type {HTMLImageElement} */ (reprise.querySelector('.decor img')));
            }
            if (!items.length) return;
            const ouverte = serieOuverte(grouper(items).series);
            const n = ouverte ? ouverte.tomes.length : items.length;
            const pct = quota && quota.total ? Math.min(100, Math.round((quota.utilise / quota.total) * 100)) : 0;
            document.body.classList.toggle('im-dossier-ouvert', !!ouverte);
            zone.innerHTML = MH.html`
                <div class="im-tete">
                    ${ouverte ? MH.html`<a class="im-retour" href="#" aria-label="Tous mes fichiers">${MH.brut(MH.icon('chevron', 18))}</a>` : ''}
                    <div class="im-titre">${ouverte ? MH.html`<h1>${ouverte.nom}</h1>` : MH.html`<h2>${`${n} fichier${n > 1 ? 's' : ''}`}</h2>`}
                        ${ouverte ? MH.html`<span class="im-compte">${`${n} ${ouverte.parties ? 'parties' : 'tomes'}`}</span>`
        : quota ? MH.html`<span class="im-compte" id="imQuotaTxt">${`${fmtSize(quota.utilise)} sur ${fmtSize(quota.total)}`}</span>` : ''}</div>
                    ${!ouverte && items.length > FILTRE_DES ? MH.html`<input type="search" class="champ im-filtre" id="imFiltre" placeholder="Chercher" aria-label="Chercher dans mes fichiers" value="${filtre}">` : ''}
                    <button type="button" class="btn btn-ghost btn-sm" id="imLot">Exporter ou renommer</button>
                </div>
                <div class="${`im-quota${pct >= 85 && !ouverte ? ' im-quota-warn' : ''}`}" id="imQuota"><i style="--part:${ouverte ? 0 : pct}%"></i></div>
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
                    ...(audio(it) ? [] : [{ ico: 'envoi', libelle: 'Envoyer à ma liseuse', act: async () => {   // INT-06
                        try { await MH.charger('assets/js/liseuse.js'); await MH.liseuse.importe(it); } catch (e) { MH.toastErreur(e); }
                    } }]),
                    // Un fichier de dossier surveillé reviendrait au prochain passage.
                    ...(it.dossier ? [] : [null, { ico: 'corbeille', libelle: 'Supprimer', danger: true, act: () => actions.supprimer(it) }]),
                ],
            });
        }

        /** Le livre en parties : ses fichiers un par un, ou tout d'un coup. */
        async function menuLivre(btn, s) {
            try { await MH.charger('assets/js/menu-contexte.js'); } catch (e) { MH.toastErreur(e); return; }
            const r = btn.getBoundingClientRect();
            MH.menuContexte({
                titre: s.nom, x: r.right, y: r.bottom, declencheur: btn,
                entrees: [
                    { ico: 'layers', libelle: 'Voir les parties', act: () => { location.hash = 'serie=' + encodeURIComponent(s.cle); } },
                    ...(s.tomes.some((t) => t.dossier) ? [] : [null, { ico: 'corbeille', libelle: 'Supprimer', danger: true, act: () => actions.supprimer(s.tomes[0], s) }]),
                ],
            });
        }

        zone.addEventListener('click', (e) => {
            const cible = /** @type {HTMLElement} */ (e.target);
            const livre = /** @type {HTMLElement|null} */ (cible.closest('[data-plus-serie]'));
            if (livre) { const s = grouper(items).series.find((x) => x.cle === livre.dataset.plusSerie); if (s) menuLivre(livre, s); return; }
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

    MH.fichiersListe = { creer, grouper, part, aReprendre, urlCouverture, fmtSize, duree };
})();
