// ============================================================
// fiche-fichier.js — la fiche d'un fichier importé (FMT-05, FMT-09)
// ------------------------------------------------------------
// Comme une œuvre en ligne : couverture, titre, série, auteurs, genres, résumé,
// et des notes à soi. Pré-remplie par ce que le fichier déclarait (FMT-03).
//
// « Trouver la fiche » demande au hub ce qu'AniList, MangaUpdates et Open
// Library savent du titre. Ce qui manquait est rempli ; ce qui était déjà écrit
// RESTE, avec la proposition juste dessous. Rien ne part avant « Enregistrer ».
//
// Chargé à la première ouverture d'une fiche.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH, API = window.API;
    if (MH.ficheFichier) return;
    const { urlCouverture } = MH.fichiersListe;
    const ICONES = { epub: 'book', cbz: 'layers', cbr: 'layers', pdf: 'fileText', m4b: 'casque', mp3: 'casque' };
    const liste = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
    const pareil = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
    /** Une image d'un autre site passe par le hub : le service ne voit pas l'appareil. */
    const image = (u) => MH.proxify(u) || u;

    /** L'image elle-même. Sans PC, un navigateur refuserait celle d'un autre site : le code natif la lit. */
    async function lireImage(u) {
        const Http = window.INKO_AUTONOME && !window.INKO_HUB ? window.Capacitor?.Plugins?.CapacitorHttp : null;
        const r = Http ? await Http.request({ url: u, method: 'GET', responseType: 'blob', connectTimeout: 15000, readTimeout: 15000 }) : await fetch(image(u));
        if (r.status >= 400) throw new Error('HTTP ' + r.status);
        return Http ? new Blob([Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0))]) : r.blob();
    }

    /** Ce qu'on demande : la série plutôt que « Berserk T. 3 », le nom sans son extension. */
    function termeDe(it) {
        const m = it.meta || {}, devine = MH.importLot.cleSerie(it.title);
        return m.serie || (devine && devine.nom) || String(it.title || '').replace(/\.[a-z0-9]{2,4}$/i, '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/[_\s]+/g, ' ').trim();
    }

    // ── La recherche ─────────────────────────────────────────
    const vignetteDe = (f, i) => MH.html`<button type="button" class="fp-carte" data-i="${i}">
        <span class="fp-couv">${f.couverture ? MH.html`<img src="${image(f.couverture)}" alt="" loading="lazy" decoding="async">` : MH.html`<b>${f.titre}</b>`}</span>
        <span class="fp-titre">${f.titre}</span>
        <span class="fp-infos">${[f.auteurs[0], f.annee, f.source].filter(Boolean).join(' · ')}</span></button>`;

    /** Ouvre la recherche ; `surChoix(fiche)` reçoit la fiche complète. */
    function chercher(it, surChoix) {
        const livre = ['epub', 'm4b', 'mp3'].includes(it.type) || (it.type === 'pdf' && !(it.meta || {}).tome);
        const corps = document.createElement('div');
        corps.className = 'fp';
        corps.innerHTML = MH.html`<form class="fp-recherche" role="search">
                <input type="search" class="champ" name="q" value="${termeDe(it)}" aria-label="Titre à chercher" autocomplete="off" enterkeyhint="search">
                <button class="btn btn-secondary">Chercher</button></form>
            <div class="fp-resultats" aria-live="polite"></div>`;
        const zone = corps.querySelector('.fp-resultats'), champ = corps.querySelector('input');
        const f = MH.feuille({ titre: 'Trouver la fiche', hauteur: 'edition', contenu: corps });
        let trouves = [], tour = 0;

        async function lancer() {
            const q = champ.value.trim(), moi = ++tour;
            if (!q) { champ.focus(); return; }
            zone.setAttribute('aria-busy', 'true');
            zone.innerHTML = MH.html`<div class="fp-grille">${Array.from({ length: 8 }, () => MH.html`<span class="fp-carte" aria-hidden="true"><span class="fp-couv skeleton"></span></span>`)}</div>`;
            let r = null, erreur = null;
            try { r = await API.ficheProposees(q, livre); } catch (e) { erreur = e; }
            if (moi !== tour) return;
            zone.removeAttribute('aria-busy');
            if (erreur) { MH.poserEtatErreur(zone, erreur, { onRetry: lancer }); return; }
            trouves = r.propositions || [];
            const muets = (r.muets || []).length ? MH.html`<p class="fp-note">Sans réponse pour l’instant : ${r.muets.join(', ')}</p>` : '';
            if (!trouves.length) {
                MH.poserEtatVide(zone, { icone: 'search', titre: 'Aucune fiche à ce titre', texte: 'Essaie le titre d’origine, ou sans le sous-titre.' });
                zone.insertAdjacentHTML('beforeend', String(muets));
                return;
            }
            zone.innerHTML = MH.html`<div class="fp-grille">${trouves.map(vignetteDe)}</div>${muets}`;
        }
        zone.addEventListener('click', async (e) => {
            const b = e.target.closest('[data-i]');
            if (!b || zone.hasAttribute('aria-busy')) return;
            let choix = trouves[Number(b.dataset.i)];
            if (!choix.complete) {
                // MangaUpdates tait les auteurs, Open Library le résumé : on les demande pour cette seule fiche.
                zone.setAttribute('aria-busy', 'true');
                b.classList.add('choisie');
                try {
                    const { fiche } = await API.ficheProposeeDetail(choix.service, choix.id);
                    choix = { ...choix, ...Object.fromEntries(Object.entries(fiche).filter(([, v]) => (Array.isArray(v) ? v.length : v))) };
                } catch (err) { /* la fiche sans son résumé vaut mieux que rien */ }
                zone.removeAttribute('aria-busy');
            }
            f.fermer();
            surChoix(choix);
        });
        corps.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); lancer(); });
        lancer();
    }

    /** La couverture du tome lui-même, quand MangaDex la connaît ; sinon celle de l'œuvre. */
    async function couvertureTrouvee(f, tome) {
        const n = parseFloat(tome);
        if (Number.isFinite(n) && f.service !== 'openlibrary') {
            try {
                const { couvertures } = await API.ficheCouvertures({ titre: f.titre });
                const duTome = (couvertures || []).filter((c) => parseFloat(c.tome) === n);
                const choix = ['fr', 'ja', 'en'].map((l) => duTome.find((c) => c.langue === l)).find(Boolean) || duTome[0];
                if (choix) return choix.vignette;
            } catch (e) { /* celle de l'œuvre fera l'affaire */ }
        }
        return f.couverture;
    }

    // ── La fiche ─────────────────────────────────────────────
    /**
     * @param {{ id: number, title: string, type: string, cover?: string, meta?: Record<string, any> }} it
     * @param {{ vignette: (b: Blob) => Promise<string|null>, recharger: () => void, freres?: any[] }} o
     *   freres : les autres tomes de la même série, à qui la même fiche peut servir
     */
    function ouvrir(it, { vignette, recharger, freres = [] }) {
        const m = it.meta || {};
        const avant = it.cover || null;
        let couverture = avant, trouvee = null;
        const form = document.createElement('form');
        form.className = 'im-fiche';
        form.noValidate = true;
        const champ = (nom, libelle, valeur, { zone = false, aide = '', attributs = '' } = {}) => MH.html`
            <div class="im-fiche-champ" data-champ="${nom}"><label><span>${libelle}</span>
                ${zone ? MH.html`<textarea name="${nom}" class="set-input" rows="4">${valeur || ''}</textarea>`
                    : MH.html`<input name="${nom}" class="set-input" value="${valeur || ''}" autocomplete="off" ${MH.brut(attributs)}>`}</label>
                ${aide ? MH.html`<small>${aide}</small>` : ''}<div class="im-fiche-propose" hidden></div></div>`;
        form.innerHTML = MH.html`
            <div class="im-fiche-haut">
                <div class="im-fiche-couvs" id="imFicheCouv"></div>
                <div class="im-fiche-gestes">
                    <button type="button" class="btn btn-secondary" data-couv="trouver">${MH.brut(MH.icon('search', 16))} Trouver la fiche</button>
                    <small class="im-fiche-aide">Auteurs, résumé et couverture, chez AniList, MangaUpdates et Open Library.</small>
                    <span><button type="button" class="btn btn-ghost btn-sm" data-couv="choisir">Changer la couverture</button>
                    <button type="button" class="btn btn-sm btn-ghost" data-couv="retirer">Retirer</button></span>
                    <input type="file" accept="image/*" hidden id="imFicheImage">
                </div>
            </div>
            ${champ('title', 'Titre', it.title)}
            <div class="im-fiche-ligne">
                ${champ('serie', 'Série', m.serie)}
                ${champ('tome', 'Tome', m.tome)}
                ${champ('numero', 'Numéro', m.numero)}
            </div>
            ${champ('auteurs', 'Auteurs', (m.auteurs || []).join(', '), { aide: 'Séparés par des virgules.' })}
            ${it.type === 'm4b' || it.type === 'mp3' ? champ('narrateurs', 'Lu par', (m.narrateurs || []).join(', '), { aide: 'Séparés par des virgules.' }) : ''}
            ${champ('genres', 'Genres', (m.genres || []).join(', '), { aide: 'Séparés par des virgules.' })}
            <div class="im-fiche-ligne deux">
                ${champ('editeur', 'Éditeur', m.editeur)}
                ${champ('annee', 'Année', m.annee, { attributs: 'inputmode="numeric" maxlength="4"' })}
            </div>
            ${champ('resume', 'Résumé', m.resume, { zone: true })}
            ${champ('notes', 'Mes notes', m.notes, { zone: true, aide: 'Visibles de toi seul.' })}
            ${freres.length ? MH.html`<label class="im-fiche-freres"><span><b>${freres.length > 1 ? `Remplir aussi les ${freres.length} autres tomes` : 'Remplir aussi l’autre tome'}</b><small>Série, auteurs, genres, éditeur et résumé. Leur titre et leur couverture ne changent pas.</small></span>
                <input type="checkbox" class="bascule" role="switch" name="freres"></label>` : ''}
            <p class="im-fiche-erreur" role="alert" hidden></p>`;
        const q = (s) => form.querySelector(s);
        const saisie = (nom) => q(`[name="${nom}"]`);

        // ── Couverture : une seule, ou l'actuelle et la trouvée côte à côte ──
        const couvs = q('#imFicheCouv');
        const dessin = (u) => (u ? MH.html`<img src="${urlCouverture(u)}" alt="Couverture">` : MH.brut(MH.icon(ICONES[it.type] || 'fileText', 32)));
        function peindreCouv() {
            const deux = trouvee && avant && trouvee !== avant && (couverture === trouvee || couverture === avant);
            couvs.innerHTML = deux
                ? MH.html`${[[avant, 'Actuelle'], [trouvee, 'Trouvée']].map(([u, nom]) => MH.html`<button type="button" class="im-fiche-choix" aria-pressed="${String(couverture === u)}" data-prendre="${nom}"><span class="im-fiche-couv"><img src="${urlCouverture(u)}" alt=""></span>${nom}</button>`)}`
                : MH.html`<div class="im-fiche-couv">${dessin(couverture)}</div>`;
            q('[data-couv="retirer"]').hidden = !couverture;
        }
        peindreCouv();
        const fichierImage = q('#imFicheImage');
        fichierImage.addEventListener('change', async () => {
            const f = fichierImage.files && fichierImage.files[0];
            if (!f) return;
            const v = await vignette(f);
            if (v) { couverture = v; peindreCouv(); } else MH.toast?.('Cette image ne peut pas être lue.');
            fichierImage.value = '';
        });

        // ── Une proposition : remplit un vide, attend sous un champ déjà écrit ──
        function proposer(nom, valeur) {
            const el = saisie(nom), ligne = q(`[data-champ="${nom}"] .im-fiche-propose`);
            const avantLui = el.value;
            if (!valeur || pareil(avantLui, valeur)) { ligne.hidden = true; return; }
            const peindre = () => {
                const prise = el.value === valeur, autre = prise ? avantLui : valeur;
                ligne.hidden = prise && !avantLui.trim();
                ligne.innerHTML = MH.html`<span>${prise ? 'Avant' : 'Trouvé'} : ${autre}</span><button type="button" class="btn btn-ghost btn-sm">${prise ? 'Remettre' : 'Utiliser'}</button>`;
                ligne.lastElementChild.addEventListener('click', () => { el.value = autre; peindre(); ligne.lastElementChild.focus(); });
            };
            if (!avantLui.trim()) { el.value = valeur; el.classList.add('im-rempli'); }
            peindre();
        }
        async function appliquer(f) {
            const tome = saisie('tome').value.trim(), enSerie = Boolean(tome || saisie('serie').value.trim() || freres.length || MH.importLot.cleSerie(it.title));
            form.querySelectorAll('.im-rempli').forEach((el) => el.classList.remove('im-rempli'));
            proposer(enSerie ? 'serie' : 'title', f.titre);
            proposer('auteurs', f.auteurs.join(', '));
            proposer('genres', f.genres.join(', '));
            proposer('editeur', f.editeur || '');
            proposer('annee', f.annee ? String(f.annee) : '');
            proposer('resume', f.resume);
            q('.im-fiche-aide').innerHTML = MH.html`Fiche de <a class="link-orange" href="${f.site || '#'}" target="_blank" rel="noopener noreferrer">${f.source}</a>. Vérifie, puis enregistre.`;
            q('[data-couv="trouver"]').lastChild.textContent = ' Une autre fiche';
            const devine = MH.importLot.cleSerie(it.title);
            const adresse = await couvertureTrouvee(f, tome || (devine ? devine.tome : ''));
            if (!adresse) return;
            try {
                trouvee = await vignette(await lireImage(adresse));
            } catch (e) { MH.err?.('fiche-fichier.js', e); trouvee = null; }
            if (trouvee && !couverture) couverture = trouvee;
            peindreCouv();
        }

        form.addEventListener('click', (e) => {
            const b = e.target.closest('[data-couv], [data-prendre]');
            if (!b) return;
            if (b.dataset.prendre) {
                couverture = b.dataset.prendre === 'Actuelle' ? avant : trouvee;
                peindreCouv();
                couvs.querySelector('[aria-pressed="true"]').focus();
            } else if (b.dataset.couv === 'choisir') fichierImage.click();
            else if (b.dataset.couv === 'retirer') { couverture = null; peindreCouv(); }
            else chercher(it, appliquer);
        });

        // ── Enregistrer ──
        const erreur = q('.im-fiche-erreur');
        const refuser = (texte, nom) => { erreur.textContent = texte; erreur.hidden = false; if (nom) saisie(nom).focus(); };
        let envoi = false;
        async function envoyer(f) {
            if (envoi) return;
            const v = (nom) => saisie(nom).value.trim();
            const titre = v('title');
            if (!titre) { refuser('Le titre ne peut pas être vide.', 'title'); return; }
            if (v('annee') && !/^(1[5-9]|20)\d\d$/.test(v('annee'))) { refuser('L’année s’écrit en quatre chiffres.', 'annee'); return; }
            const commun = { serie: v('serie'), auteurs: liste(v('auteurs')), genres: liste(v('genres')), editeur: v('editeur'), annee: v('annee') ? Number(v('annee')) : undefined, resume: v('resume') };
            // On garde ce que la fiche ne montre pas (langue, fichier d'origine…).
            const meta = { ...m, ...commun, tome: v('tome'), numero: v('numero'), notes: v('notes'), ...(saisie('narrateurs') ? { narrateurs: liste(v('narrateurs')) } : {}) };
            envoi = true; erreur.hidden = true;
            try {
                await API.local.modifier(it.id, { title: titre, meta, ...(couverture !== avant ? { cover: couverture } : {}) });
                if (saisie('freres')?.checked) {
                    // Un champ vide ici n'efface pas celui d'un autre tome.
                    const rempli = Object.fromEntries(Object.entries(commun).filter(([, x]) => (Array.isArray(x) ? x.length : x)));
                    for (const t of freres) await API.local.modifier(t.id, { meta: { ...(t.meta || {}), ...(t.meta && (t.meta.tome || t.meta.numero) ? {} : { tome: String(t.tome) }), ...rempli } });
                }
                f.fermer();
                MH.toast?.(saisie('freres')?.checked ? `Fiche enregistrée pour ${freres.length + 1} tomes` : 'Fiche enregistrée');
                recharger();
            } catch (e) {
                refuser(e.network ? 'Le hub ne répond pas. Réessaie dans un instant.' : ((e.data && e.data.error) || e.message));
            } finally { envoi = false; }
        }
        const f = MH.feuille({
            titre: 'Fiche du fichier', hauteur: 'edition', contenu: form,
            actions: [{ libelle: 'Annuler', onClick: (x) => x.fermer() }, { libelle: 'Enregistrer', principal: true, onClick: envoyer }],
        });
        form.addEventListener('submit', (e) => { e.preventDefault(); envoyer(f); });
        saisie('title').focus();
    }

    MH.ficheFichier = { ouvrir, termeDe };
})();
