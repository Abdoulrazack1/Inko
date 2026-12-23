// ============================================================
// recherche-image.js — chercher une œuvre avec une image (DEC-12)
// ------------------------------------------------------------
// Une couverture, une planche ou une capture d'écran, choisie, collée ou
// déposée sur la page Recherche. On la compare d'abord à ce que cet appareil
// connaît (couvertures de la bibliothèque, planches ouvertes dans le lecteur),
// puis, si on le demande, aux couvertures des catalogues. L'image ne sort pas
// de l'appareil.
// ============================================================
(function () {
    'use strict';
    if (window.MHRechercheImage) return;

    const E = () => window.MHEmpreinte, V = () => window.MHImagesVues;
    const EN_MEME_TEMPS = 6;
    const PAGES_CATALOGUE = 2, PAR_PAGE = 48;

    let zone = null, adresse = null, tour = 0, arret = null;
    let recherche = null;   // l'image réduite, en gris
    let trouves = [];

    const fiche = (it) => `serie.html?id=${encodeURIComponent(it.mangaId)}&source=${encodeURIComponent(it.source || '')}`;

    // ── Lire les images ──────────────────────────────────────

    function charger(src) {
        return new Promise((ok, non) => {
            const img = new Image();
            img.decoding = 'async';
            img.onload = () => ok(img);
            img.onerror = () => non(new Error('img'));
            img.src = src;
        });
    }

    /** Pose une vignette sur chaque œuvre dont la couverture se lit ; les vignettes connues ne coûtent rien. */
    async function avecVignettes(oeuvres, avancer, signal) {
        let connues = new Map();
        try { connues = await V().couvertures(); } catch (e) { /* navigation privée : on relit tout */ }
        const manquent = oeuvres.filter((o) => o.cover && !connues.has(o.cover));
        const neuves = [];
        let i = 0, faits = 0;
        await Promise.all(Array.from({ length: EN_MEME_TEMPS }, async () => {
            while (i < manquent.length && !signal.aborted) {
                const o = manquent[i++];
                try {
                    const vignette = E().deImage(await charger(MH.proxify(o.cover)));   // par le hub : le navigateur ne laisse pas lire l'image d'un autre site
                    connues.set(o.cover, vignette);
                    neuves.push({ url: o.cover, vignette });
                } catch (e) { /* couverture absente : elle sera relue la prochaine fois */ }
                avancer(++faits, manquent.length);
            }
        }));
        V().garderCouvertures(neuves).catch(() => { /* espace plein */ });
        return oeuvres.map((o) => ({ ...o, ...(connues.get(o.cover) || {}) })).filter((o) => o.v);
    }

    /** Ce que cet appareil connaît : la bibliothèque, puis les planches ouvertes de séries encore connues du compte. */
    async function connues(avancer, signal) {
        const [favoris, progression, lus] = await Promise.all([
            API.me.favorites().catch(() => window.Storage?.getCachedLibrary?.()?.favs || []),
            API.me.progress().catch(() => ({})),
            API.me.readChapters().catch(() => ({})),
        ]);
        const visibles = (favoris || []).filter((f) => window.MH.cachees?.visible(f) ?? true);
        const cachees = new Set((favoris || []).filter((f) => !visibles.includes(f)).map((f) => String(f.mangaId)));
        const couvertures = await avecVignettes(visibles.map((f) => ({ mangaId: String(f.mangaId), source: f.source, titre: f.title, cover: f.cover, suivie: true })), avancer, signal);
        const suivies = new Map(visibles.map((f) => [String(f.mangaId), f]));
        const encore = new Set([...suivies.keys(), ...Object.keys(progression || {}), ...Object.keys(lus || {})]);
        let planches = [];
        try { planches = await V().planches(); } catch (e) { /* navigation privée */ }
        return [...couvertures, ...planches.filter((p) => encore.has(p.mangaId) && !cachees.has(p.mangaId))
            .map((p) => { const f = suivies.get(p.mangaId); return { ...p, titre: f?.title || p.titre, cover: f?.cover || p.cover, suivie: !!f }; })];
    }

    /** Les couvertures les plus demandées de chaque source allumée. */
    async function catalogues(avancer, signal) {
        const sources = ((await API.sources.list()) || []).filter((s) => (MH.isSourceEnabled ? MH.isSourceEnabled(s.id) : true)
            && (s.capabilities || []).includes('popular') && (MH.nsfwAllowed?.() || (!s.nsfw && s.contenu !== 'adulte')));
        const vus = new Set(), oeuvres = [];
        await Promise.all(sources.flatMap((s) => Array.from({ length: PAGES_CATALOGUE }, async (_, p) => {
            const d = await API.mangas.popularFor(s.id, { limit: PAR_PAGE, offset: p * PAR_PAGE }).catch(() => null);
            for (const m of d?.results || []) {
                const cover = m.coverThumb || m.cover, cle = s.id + '|' + m.id;
                if (!cover || vus.has(cle) || (MH.isAdultManga?.(m) && !MH.nsfwAllowed?.()) || window.MH.masquage?.masque?.(m, s.id)) continue;
                vus.add(cle);
                oeuvres.push({ mangaId: String(m.id), source: s.id, nomSource: s.name, titre: m.title, cover });
            }
        })));
        return avecVignettes(oeuvres, avancer, signal);
    }

    // ── L'écran ──────────────────────────────────────────────

    const ICO_FERMER = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

    function installer() {
        zone = document.createElement('section');
        zone.id = 'seImage';
        zone.className = 'se-image-zone';
        zone.setAttribute('aria-label', 'Chercher avec une image');
        zone.innerHTML = MH.html`<input type="file" accept="image/*" id="seImageFichier" hidden>
            <div class="se-i-corps" id="seImageCorps"></div>
            <button type="button" class="se-i-fermer" aria-label="Fermer la recherche par image">${MH.brut(ICO_FERMER)}</button>`.toString();
        document.querySelector('.se-bar').after(zone);
        const champ = /** @type {HTMLInputElement} */ (zone.querySelector('#seImageFichier'));
        champ.addEventListener('change', () => { const f = champ.files[0]; champ.value = ''; if (f) chercher(f); });
        zone.querySelector('.se-i-fermer').addEventListener('click', () => { fermer(); document.getElementById('seImageBtn')?.focus(); });
        zone.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); fermer(); document.getElementById('seImageBtn')?.focus(); } });
        zone.addEventListener('click', (e) => {
            const b = /** @type {HTMLElement} */ (e.target).closest('[data-i-act]');
            if (!b) return;
            const act = /** @type {HTMLElement} */ (b).dataset.iAct;
            if (act === 'choisir') champ.click();
            if (act === 'catalogues') dansCatalogues();
            if (act === 'arreter') { arret?.abort(); }
        });
    }

    function invite() {
        const corps = document.getElementById('seImageCorps');
        MH.poserEtatVide(corps, {
            signe: ['探', 262], titre: 'Retrouve une œuvre avec une image',
            texte: 'Une couverture, une planche ou une capture d’écran. Elle reste sur cet appareil.',
            actions: [{ libelle: 'Choisir une image', onClick: () => document.getElementById('seImageFichier').click() }],
        });
    }

    const encadrer = (z) => {
        const c = zone.querySelector('.se-i-cadre');
        if (!c) return;
        // Toute l'image : rien à montrer du doigt.
        c.hidden = !z || (z.l > 0.94 && z.h > 0.94);
        if (!c.hidden) Object.assign(c.style, { left: `${z.x * 100}%`, top: `${z.y * 100}%`, width: `${z.l * 100}%`, height: `${z.h * 100}%` });
    };

    function dire(texte, part) {
        const d = zone.querySelector('.se-i-dit');
        if (!d) return;
        d.querySelector('p').textContent = texte;
        /** @type {HTMLElement} */ (d.querySelector('.se-i-barre')).style.setProperty('--avance', String(part));
    }

    function ossature() {
        document.getElementById('seImageCorps').innerHTML = MH.html`<div class="se-i-deux">
            <div class="se-i-image"><div class="se-i-photo"><img src="${adresse}" alt="Ton image"><span class="se-i-cadre" aria-hidden="true" hidden></span></div>
                <button type="button" class="btn btn-ghost" data-i-act="choisir">Autre image</button></div>
            <div class="se-i-resultats"><div class="se-i-dit"><p role="status"></p><div class="se-i-barre" aria-hidden="true"></div>
                <button type="button" class="btn btn-ghost" data-i-act="arreter">Arrêter</button></div></div></div>`.toString();
    }

    const ou = (it) => (it.page ? (it.chapitre ? `Chapitre ${it.chapitre}, page ${it.page}` : `Page ${it.page}`) : it.nomSource ? `Couverture · ${it.nomSource}` : 'Couverture');
    const lien = (it) => (it.page ? MH.readerHref(it.mangaId, it.chapitreId, it.source, it.page) : fiche(it));

    function montrer({ partout }) {
        // Une œuvre reconnue par sa couverture et trois planches ne compte qu'une fois.
        const vues = new Set();
        const liste = trouves.sort((a, b) => b.score - a.score).filter(({ item }) => { const k = item.source + '|' + item.mangaId; return !vues.has(k) && vues.add(k); });
        const r = zone.querySelector('.se-i-resultats');
        const plus = partout ? '' : MH.html`<button type="button" class="btn ${liste.length ? 'btn-ghost' : 'btn-primary'}" data-i-act="catalogues">Chercher dans les catalogues</button>`;
        encadrer(liste[0]?.zone);
        if (!liste.length) {
            r.innerHTML = MH.html`<div class="se-i-rien" role="status"><h2>${partout ? 'Rien de ressemblant' : 'Rien de ressemblant dans ta bibliothèque'}</h2>
                <p>${partout ? 'Essaie une image plus nette, ou recadrée sur la couverture.' : 'Inko peut comparer ton image aux couvertures les plus demandées de tes sources.'}</p>
                <div class="se-i-gestes">${plus}</div></div>`.toString();
            return;
        }
        const [{ item: a, sur }, ...autres] = liste;
        const img = MH.brut(MH.cover(a.cover, MH.placeholderCover(a.mangaId)));
        r.innerHTML = MH.html`<article class="se-i-trouve" aria-label="${a.titre || a.mangaId}">
                <a class="se-i-couv" href="${fiche(a)}" tabindex="-1" aria-hidden="true"><img src="${img}" alt="" data-repli="${MH.placeholderCover(a.mangaId)}"></a>
                <div class="se-i-infos"><p class="se-i-sur" role="status">${sur ? 'Trouvé' : 'Peut-être'}</p>
                    <h2>${a.titre || a.mangaId}</h2><p class="se-i-ou">${ou(a)}</p></div>
                <div class="se-i-gestes">${a.page ? MH.html`<a class="btn btn-primary" href="${lien(a)}">Ouvrir cette page</a><a class="btn btn-ghost" href="${fiche(a)}">Voir la fiche</a>`
        : MH.html`<a class="btn btn-primary" href="${fiche(a)}">Voir la fiche</a>`}</div></article>
            ${autres.length ? MH.html`<h3 class="se-i-titre">Ça y ressemble aussi</h3><ul class="se-i-autres">${autres.map(({ item }) => MH.html`<li><a href="${lien(item)}">
                <img src="${MH.brut(MH.cover(item.cover, MH.placeholderCover(item.mangaId)))}" alt="" loading="lazy" data-repli="${MH.placeholderCover(item.mangaId)}">
                <span><strong>${item.titre || item.mangaId}</strong><small>${ou(item)}</small></span></a></li>`)}</ul>` : ''}
            ${plus ? MH.html`<div class="se-i-gestes se-i-suite">${plus}</div>` : ''}`.toString();
        window.MHCouleur?.teinter(r.querySelector('.se-i-trouve'), r.querySelector('.se-i-couv img'));
    }

    /** Une passe : rassembler les images à comparer, puis comparer. */
    async function passer(rassembler, verbe, fin) {
        const my = ++tour;
        arret?.abort();
        arret = new AbortController();
        const signal = arret.signal;
        try {
            dire(verbe(0, 0), 0);
            const items = await rassembler((n, sur) => { if (my === tour) dire(verbe(n, sur), 0.6 * n / sur); }, signal);
            if (my !== tour) return;
            if (!signal.aborted) {
                const r = await E().chercher(recherche, items, { arret: signal, avancer: (n, sur) => { if (my === tour) dire(`Comparaison : ${n} sur ${sur}`, 0.6 + 0.4 * n / sur); } });
                if (my !== tour) return;
                trouves = trouves.concat(r);
            }
            montrer(fin);
        } catch (e) {
            if (my !== tour) return;
            MH.poserEtatErreur(zone.querySelector('.se-i-resultats'), e, { onRetry: () => { ossature(); passer(rassembler, verbe, fin); } });
        }
    }

    const dansBibliotheque = () => passer(connues, (n, sur) => (sur ? `Lecture de tes couvertures : ${n} sur ${sur}` : 'Lecture de tes couvertures'), { partout: false });
    function dansCatalogues() {
        const avant = trouves;
        ossature();
        zone.querySelector('[data-i-act="arreter"]').focus();
        trouves = avant;
        passer(catalogues, (n, sur) => (sur ? `Lecture des catalogues : ${n} sur ${sur}` : 'Lecture des catalogues'), { partout: true });
    }

    /** @param {Blob} fichier */
    async function chercher(fichier) {
        const url = URL.createObjectURL(fichier);
        let img = null;
        try { img = await charger(url); recherche = E().gris(img); } catch (e) { recherche = null; }
        if (!recherche) {
            URL.revokeObjectURL(url);
            MH.toast('Cette image ne s’ouvre pas. Essaie un JPEG ou un PNG.');
            return;
        }
        if (adresse) URL.revokeObjectURL(adresse);
        adresse = url;
        trouves = [];
        ossature();
        zone.scrollIntoView({ block: 'nearest' });
        dansBibliotheque();
    }

    function fermer() {
        tour++;
        arret?.abort();
        document.body.classList.remove('se-par-image');
        zone.hidden = true;
        if (adresse) { URL.revokeObjectURL(adresse); adresse = null; }
    }

    /** @param {Blob} [fichier] sans lui, on propose d'en choisir une */
    async function ouvrir(fichier) {
        await Promise.all([MH.charger('assets/js/empreinte-image.js'), MH.charger('assets/js/images-vues.js'), window.MH.cachees || MH.charger('assets/js/categories-cachees.js')]);
        if (!zone) installer();
        zone.hidden = false;
        document.body.classList.add('se-par-image');
        if (fichier) { chercher(fichier); return; }
        invite();
        /** @type {HTMLElement} */ (zone.querySelector('.btn')).focus();
    }

    window.MHRechercheImage = { ouvrir, fermer, get ouverte() { return !!zone && !zone.hidden; } };
})();
