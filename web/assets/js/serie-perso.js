// serie-perso.js — BIB-07 et BIB-08 : corriger la fiche d'une série suivie, choisir sa couverture.
// La fiche de la source n'est jamais modifiée : on pose la sienne par-dessus,
// et un champ vide reprend ce que dit la source.
(function () {
    'use strict';

    const LARGEUR = 480, POIDS_MAX = 90000;   // caractères du texte base64, loin sous la limite du serveur

    /** La fiche à AFFICHER. `manga` reste celle de la source : elle sert aux recherches. */
    function appliquer(manga, perso) {
        if (!perso) return manga;
        const vue = { ...manga };
        for (const c of ['title', 'titleAlt', 'author', 'description', 'tags']) if (perso[c]) vue[c] = perso[c];
        if (perso.cover) vue.cover = vue.coverLarge = vue.coverThumb = perso.cover;
        return vue;
    }

    /** Ne garde que ce qui diffère de la source. */
    function differences(manga, saisie) {
        const out = {};
        for (const c of ['title', 'titleAlt', 'author', 'description']) {
            const t = (saisie[c] || '').trim();
            if (t && t !== String(manga[c] || '').trim()) out[c] = t;
        }
        const tags = (saisie.tags || '').split(',').map((t) => t.trim()).filter(Boolean);
        if (tags.length && tags.join('|') !== (manga.tags || []).join('|')) out.tags = tags;
        if (saisie.cover) out.cover = saisie.cover;
        return out;
    }

    // Réduite ICI : une photo de téléphone pèse plusieurs mégaoctets, et cette
    // image voyage avec la bibliothèque et la sauvegarde.
    async function reduire(fichier) {
        const adresse = URL.createObjectURL(fichier);
        try {
            const img = new Image();
            img.src = adresse;
            await img.decode();
            for (let l = Math.min(LARGEUR, img.naturalWidth), q = 0.85; l > 80; l = Math.round(l * 0.85), q = 0.75) {
                const c = document.createElement('canvas');
                c.width = l; c.height = Math.round(l * img.naturalHeight / img.naturalWidth);
                const x = c.getContext('2d');
                x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);   // un fond transparent virerait au noir
                x.drawImage(img, 0, 0, c.width, c.height);
                const d = c.toDataURL('image/jpeg', q);
                if (d.length <= POIDS_MAX) return d;
            }
            throw new Error('trop lourde');
        } finally { URL.revokeObjectURL(adresse); }
    }

    /**
     * @param {{ manga: any, perso: any, couvertures: () => Promise<{nom: string, url: string}[]>, enregistrer: (f: any) => Promise<void> }} o
     */
    function ouvrir(o) {
        const MH = window.MH, p = o.perso || {}, m = o.manga, veil = document.createElement('div');
        let cover = p.cover || '';
        const deSource = m.coverLarge || m.cover || '';
        const champ = (id, nom, vaut, source, max) => MH.html`<label class="list-modal-label" for="perso-${id}">${nom}</label>
            <input type="text" id="perso-${id}" name="${id}" class="list-modal-input" maxlength="${max}" value="${vaut || ''}" placeholder="${source || ''}">`;
        veil.className = 'mh-modal-veil';
        veil.innerHTML = MH.html`<form class="mh-modal perso-modal" role="dialog" aria-modal="true" aria-labelledby="persoTitre">
            <div class="mh-modal-title" id="persoTitre">Modifier la fiche</div>
            <p class="mh-modal-msg">Un champ vide reprend ce que dit la source.</p>
            ${champ('title', 'Titre', p.title, m.title, 512)}
            ${champ('titleAlt', 'Titre alternatif', p.titleAlt, m.titleAlt, 512)}
            ${champ('author', 'Auteur', p.author, m.author, 255)}
            ${champ('tags', 'Genres, séparés par des virgules', (p.tags || []).join(', '), (m.tags || []).join(', '), 1200)}
            <label class="list-modal-label" for="perso-description">Résumé</label>
            <textarea id="perso-description" name="description" class="list-modal-input" rows="4" maxlength="10000" placeholder="${(m.description || '').slice(0, 300)}">${p.description || ''}</textarea>
            <div class="list-modal-label" id="persoCouvTitre">Couverture</div>
            <div class="perso-couvertures" role="group" aria-labelledby="persoCouvTitre"></div>
            <div class="perso-import">
                <label class="btn btn-ghost btn-sm perso-fichier"><span>Importer une image</span><input type="file" accept="image/*" class="sr-only"></label>
                <input type="url" id="persoAdresse" class="list-modal-input" placeholder="https://…" aria-label="Adresse d’une image">
                <button type="button" class="btn btn-ghost btn-sm" data-adresse>Utiliser</button>
            </div>
            <div class="mh-modal-actions">
                <button type="button" class="mh-modal-btn ghost" data-source-fiche>Revenir à la source</button>
                <button type="button" class="mh-modal-btn ghost" data-annuler>Annuler</button>
                <button type="submit" class="mh-modal-btn primary">Enregistrer</button></div></form>`;
        document.body.appendChild(veil);
        const form = veil.querySelector('form'), rang = form.querySelector('.perso-couvertures'),
            ok = form.querySelector('[type=submit]'), adresse = form.querySelector('#persoAdresse');
        const choix = [{ nom: 'Source', url: '' }];
        const ajouter = (nom, url) => { if (url && url !== deSource && !choix.some((c) => c.url === url)) choix.push({ nom, url }); };
        const peindre = () => {
            rang.innerHTML = MH.html`${choix.map((c) => MH.html`<button type="button" class="perso-couv" data-url="${c.url}" aria-pressed="${c.url === cover}">
                <img src="${MH.proxify(c.url || deSource) || MH.placeholderCover(m.id)}" alt="" data-repli="${MH.placeholderCover(m.id)}"><span>${c.nom}</span></button>`)}`;
        };
        ajouter('Actuelle', cover);
        peindre();
        Promise.resolve(o.couvertures()).then((l) => { (l || []).forEach((c) => ajouter(c.nom, c.url)); if (veil.isConnected) peindre(); }).catch(() => {});

        const fermer = () => { liberer(); veil.remove(); };
        const liberer = MH.piegerFocus?.(form, { surEchap: () => fermer() }) || (() => {});
        const envoyer = async (fiche) => {
            ok.disabled = true;
            try { await o.enregistrer(fiche); fermer(); } catch (err) { ok.disabled = false; MH.toastErreur(err); }
        };
        rang.addEventListener('click', (e) => {
            const b = e.target.closest('.perso-couv');
            if (!b) return;
            cover = b.dataset.url;
            for (const x of rang.children) x.setAttribute('aria-pressed', String(x === b));
        });
        form.querySelector('input[type=file]').addEventListener('change', async (e) => {
            const f = e.target.files[0];
            e.target.value = '';
            if (!f) return;
            try { cover = await reduire(f); ajouter('Importée', cover); peindre(); } catch (err) { MH.toast('Image illisible : choisis un fichier JPEG, PNG ou WebP.'); }
        });
        const parAdresse = () => {
            const u = adresse.value.trim();
            if (!/^https?:\/\/\S+$/i.test(u)) { MH.toast('Colle une adresse qui commence par https://'); return; }
            cover = u; ajouter('Adresse', u); adresse.value = ''; peindre();
        };
        form.querySelector('[data-adresse]').addEventListener('click', parAdresse);
        adresse.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); parAdresse(); } });
        veil.addEventListener('click', (e) => { if (e.target.closest('[data-annuler]')) fermer(); });
        form.querySelector('[data-source-fiche]').addEventListener('click', () => envoyer({}));
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const s = { cover };
            for (const c of ['title', 'titleAlt', 'author', 'description', 'tags']) s[c] = form.elements[c].value;
            envoyer(differences(m, s));
        });
    }

    window.MHPerso = { appliquer, differences, ouvrir, reduire };
})();
