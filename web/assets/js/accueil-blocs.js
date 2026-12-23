// accueil-blocs.js — l'accueil à sa façon : ordre et visibilité (PAGE-01),
// et rayons composés à partir de sa bibliothèque (DEC-09)
//
// Les blocs sont DÉPLACÉS dans la page, pas réordonnés en CSS : la tabulation
// et les lecteurs d'écran suivent alors le même ordre que l'œil.
//
// Un rayon composé montre une partie de la bibliothèque : une catégorie, une
// étiquette, un statut, les séries les plus en retard ou celles laissées de
// côté. Il se range et se masque comme les blocs de base ; accueil.js le
// remplit (évènement `accueil:rayons`).
(function () {
    'use strict';
    const CLE = 'accueilBlocs';
    const BLOCS = { homeContinue: 'Reprendre la lecture', shelfNew: 'Nouveaux chapitres', shelfFile: 'À lire ensuite', shelfParcours: 'Parcours de lecture', shelfClubs: 'Clubs de lecture', shelfFoyer: 'Dans le foyer', shelfDecouvrir: 'Découvrir' };
    const BASE = Object.keys(BLOCS);
    const RAYONS_MAX = 8;
    // DEC-09 : les sortes de rayons composés. `valeur` dit s'il faut choisir quoi.
    const TYPES = {
        categorie: { nom: 'Une catégorie', valeur: true },
        etiquette: { nom: 'Une étiquette', valeur: true },
        statut: { nom: 'Un statut', valeur: true },
        retard: { nom: 'Les plus en retard', titre: 'Les plus en retard' },
        cote: { nom: 'Laissées de côté', titre: 'Laissées de côté' },
    };
    const STATUTS = { reading: 'En cours', planned: 'À lire', paused: 'En pause', completed: 'Terminé', dropped: 'Abandonné' };

    /** Un rayon composé propre, ou null. */
    function rayonValide(r) {
        if (!r || typeof r !== 'object' || !/^rayon-[a-z0-9]{1,16}$/.test(String(r.id)) || !TYPES[r.type]) return null;
        const valeur = TYPES[r.type].valeur ? String(r.valeur ?? '').trim().slice(0, 100) : '';
        if (TYPES[r.type].valeur && !valeur) return null;
        if (r.type === 'statut' && !STATUTS[valeur]) return null;
        return { id: r.id, type: r.type, valeur };
    }
    /** Le titre d'un rayon composé. */
    function titreRayon(r) {
        if (r.type === 'statut') return STATUTS[r.valeur] || r.valeur;
        if (r.type === 'etiquette') return '#' + r.valeur;
        return TYPES[r.type].titre || r.valeur;
    }

    /**
     * Les séries d'un rayon composé, dans l'ordre où il les montre.
     * @param {object[]} favs  favoris (archivés exclus)
     * @param {{type:string, valeur:string}} r
     * @param {Object<string,{updatedAt?:string}>} progres  par série
     * @param {number} maintenant
     */
    function contenuRayon(favs, r, progres = {}, maintenant = Date.now()) {
        const vivants = (favs || []).filter((f) => !f.archivedAt);
        const nonLus = (f) => Number(f.unreadCount) || 0;
        if (r.type === 'categorie') return vivants.filter((f) => f.category === r.valeur);
        if (r.type === 'etiquette') return vivants.filter((f) => (f.etiquettes || []).includes(r.valeur));
        if (r.type === 'statut') return vivants.filter((f) => f.status === r.valeur);
        if (r.type === 'retard') return vivants.filter((f) => nonLus(f) > 0).sort((a, b) => nonLus(b) - nonLus(a));
        if (r.type === 'cote') {
            // Des chapitres attendent, et rien n'a été lu depuis 30 jours (ou jamais).
            const derniere = (f) => Date.parse(progres[f.mangaId]?.updatedAt || '') || 0;
            return vivants.filter((f) => nonLus(f) > 0 && !['completed', 'dropped'].includes(f.status) && maintenant - derniere(f) > 30 * 86400000)
                .sort((a, b) => derniere(a) - derniere(b));
        }
        return [];
    }

    /** Toujours tous les blocs, une fois chacun : un bloc ajouté plus tard arrive à la fin, visible. */
    function valider(v) {
        try { v = typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { v = null; }
        const vus = new Set();
        const rayons = (Array.isArray(v?.rayons) ? v.rayons : []).map(rayonValide)
            .filter((r) => r && !vus.has(r.id) && vus.add(r.id)).slice(0, RAYONS_MAX);
        const IDS = [...BASE, ...rayons.map((r) => r.id)];
        const ordre = [...new Set(Array.isArray(v?.ordre) ? v.ordre : [])].filter((id) => IDS.includes(id));
        const caches = (Array.isArray(v?.caches) ? v.caches : []).filter((id) => IDS.includes(id));
        // Un bloc arrivé avec une mise à jour prend sa place d'origine, après celui
        // qui le précède : tout en bas, personne ne le voyait.
        BASE.forEach((id, i) => {
            const avant = i ? ordre.indexOf(BASE[i - 1]) : -1;
            if (avant >= 0 && !ordre.includes(id)) ordre.splice(avant + 1, 0, id);
        });
        return { ordre: [...ordre, ...IDS.filter((id) => !ordre.includes(id))], caches: [...new Set(caches)], rayons };
    }
    const nomBloc = (id) => BLOCS[id] || titreRayon(etat.rayons.find((r) => r.id === id) || { type: 'retard' });
    let etat = valider(window.Storage?.getPref?.(CLE));

    /** La section d'un rayon composé, créée au besoin ; celles des rayons retirés partent. */
    function poserSections() {
        const page = document.getElementById(BASE[0])?.parentNode;
        if (!page) return;
        const voulus = new Set(etat.rayons.map((r) => r.id));
        page.querySelectorAll('[data-rayon]').forEach((z) => { if (!voulus.has(z.id)) z.remove(); });
        for (const r of etat.rayons) {
            let z = document.getElementById(r.id);
            if (!z) {
                z = document.createElement('section');
                z.className = 'shelf';
                z.id = r.id;
                z.hidden = true;   // accueil.js le montre s'il a du contenu
                z.innerHTML = window.MH.html`<div class="shelf-head"><h2 class="shelf-title"></h2><p class="shelf-sub"></p></div>
                    <div class="shelf-track"></div>`.toString();
                page.appendChild(z);
            }
            z.dataset.rayon = r.type;
            z.dataset.valeur = r.valeur;
            z.querySelector('.shelf-title').textContent = titreRayon(r);
        }
    }

    function appliquer() {
        poserSections();
        const zones = etat.ordre.map((id) => document.getElementById(id)).filter(Boolean);
        const page = zones[0]?.parentNode;
        if (!page) return;
        // `hidden` sert déjà à dire « rien à montrer » : une classe à part.
        zones.forEach((z) => z.classList.toggle('bloc-masque', etat.caches.includes(z.id)));
        const presents = [...page.children].filter((z) => zones.includes(z));
        if (presents.some((z, i) => z !== zones[i])) zones.forEach((z) => page.appendChild(z));
        // « Par genre » (accueil-debut.js) n'est pas dans la liste : il suit « Découvrir », où qu'il aille.
        const genres = document.getElementById('dbGenres');
        if (genres) document.getElementById('shelfDecouvrir')?.after(genres);
        const tout = document.getElementById('accueilVide');
        if (tout) tout.hidden = etat.caches.length < etat.ordre.length;
        document.dispatchEvent(new CustomEvent('accueil:rayons'));
    }
    // Un envoi à la fois, et toujours le dernier état. Monter un bloc quatre
    // fois de suite partait en quatre écritures simultanées : le serveur
    // pouvait garder une ancienne, et l'autre appareil retrouvait un accueil
    // qui n'était plus le bon.
    let envoi = Promise.resolve();
    let aEnvoyer = null;
    function pousser(s) {
        aEnvoyer = s;
        envoi = envoi.then(() => {
            if (aEnvoyer === null) return undefined;
            const v = aEnvoyer; aEnvoyer = null;
            return window.API.me.saveSettings({ [CLE]: v }).catch(() => { /* l'appareil les garde */ });
        });
    }
    function enregistrer() {
        const s = JSON.stringify(etat);
        window.Storage?.setPref?.(CLE, s);
        if (window.API?.isLoggedIn?.()) pousser(s);
        appliquer();
    }
    async function recevoir() {
        if (!window.API?.isLoggedIn?.()) return;
        let r;
        try { r = await window.API.me.settings(); } catch (e) { return; }
        const v = r?.[CLE] ?? r?.data?.[CLE];
        if (v == null) return;
        etat = valider(v);
        window.Storage?.setPref?.(CLE, JSON.stringify(etat));
        appliquer();
    }

    function ouvrir() {
        const MH = window.MH, corps = document.createElement('div');
        const peindre = (focus) => {
            corps.innerHTML = MH.html`<ul class="accueil-blocs">${etat.ordre.map((id, i) => MH.html`<li>
                <label><input type="checkbox" data-bloc="${id}" ${etat.caches.includes(id) ? '' : 'checked'}><span>${nomBloc(id)}</span></label>
                <button type="button" class="btn btn-ghost btn-sm" data-sens="-1" data-i="${i}" ${i ? '' : 'disabled'} aria-label="Monter : ${nomBloc(id)}">${MH.brut(MH.icon('haut', 16))}</button>
                <button type="button" class="btn btn-ghost btn-sm" data-sens="1" data-i="${i}" ${i < etat.ordre.length - 1 ? '' : 'disabled'} aria-label="Descendre : ${nomBloc(id)}">${MH.brut(MH.icon('chevron', 16))}</button>
                ${BLOCS[id] ? '' : MH.html`<button type="button" class="btn btn-ghost btn-sm" data-retirer="${id}" aria-label="Retirer le rayon : ${nomBloc(id)}">${MH.brut(MH.icon('fermer', 16))}</button>`}</li>`)}</ul>
                <p class="accueil-blocs-note">Un bloc sans contenu ne s’affiche pas, même coché.</p>
                ${etat.rayons.length < RAYONS_MAX ? MH.html`<form class="accueil-rayon-ajout">
                    <h3 class="accueil-rayon-titre">Ajouter un rayon de ma bibliothèque</h3>
                    <div class="accueil-rayon-champs">
                        <select name="type" class="set-input" aria-label="Sorte de rayon">${Object.entries(TYPES).map(([k, t]) => MH.html`<option value="${k}">${t.nom}</option>`)}</select>
                        <select name="valeur" class="set-input" aria-label="Laquelle"></select>
                        <button type="submit" class="btn btn-secondary btn-sm">Ajouter</button>
                    </div></form>` : MH.html`<p class="accueil-blocs-note">${RAYONS_MAX} rayons au plus.</p>`}`;
            remplirValeurs();
            if (focus) (corps.querySelector(`[data-i="${focus.i}"][data-sens="${focus.sens}"]:not(:disabled)`) || corps.querySelector(`[data-i="${focus.i}"]:not(:disabled)`))?.focus();
        };
        corps.addEventListener('change', (e) => {
            const id = e.target.dataset.bloc;
            if (!id) return;
            etat.caches = e.target.checked ? etat.caches.filter((x) => x !== id) : [...etat.caches, id];
            enregistrer();
        });
        // Les valeurs proposées viennent de la bibliothèque (accueil.js).
        const remplirValeurs = () => {
            const f = corps.querySelector('.accueil-rayon-ajout');
            if (!f) return;
            const type = f.elements.type.value, sel = f.elements.valeur;
            const favs = (typeof window.MHAccueilBlocs.favoris === 'function' && window.MHAccueilBlocs.favoris()) || [];
            const coll = new Intl.Collator('fr', { sensitivity: 'base' });
            let choix = [];
            if (type === 'statut') choix = Object.entries(STATUTS);
            if (type === 'categorie') choix = [...new Set(favs.map((x) => x.category).filter(Boolean))].sort(coll.compare).map((c) => [c, c]);
            if (type === 'etiquette') choix = [...new Set(favs.flatMap((x) => x.etiquettes || []))].sort(coll.compare).map((c) => [c, '#' + c]);
            sel.hidden = !TYPES[type].valeur;
            sel.innerHTML = MH.html`${choix.map(([v, l]) => MH.html`<option value="${v}">${l}</option>`)}`.toString();
            f.querySelector('[type="submit"]').disabled = TYPES[type].valeur && !choix.length;
            if (TYPES[type].valeur && !choix.length) sel.innerHTML = MH.html`<option value="">Aucune dans ta bibliothèque</option>`.toString();
        };
        corps.addEventListener('input', (e) => { if (e.target.name === 'type') remplirValeurs(); });
        corps.addEventListener('submit', (e) => {
            e.preventDefault();
            const f = e.target;
            const r = rayonValide({ id: 'rayon-' + Date.now().toString(36), type: f.elements.type.value, valeur: f.elements.valeur.value });
            if (!r) return;
            if (etat.rayons.some((x) => x.type === r.type && x.valeur === r.valeur)) { MH.toast?.('Ce rayon est déjà sur l’accueil'); return; }
            etat = valider({ ...etat, rayons: [...etat.rayons, r] });
            enregistrer(); peindre();
            MH.toast?.(`Rayon « ${titreRayon(r)} » ajouté`);
        });
        corps.addEventListener('click', (e) => {
            const x = e.target.closest('[data-retirer]');
            if (x) {
                etat = valider({ ...etat, rayons: etat.rayons.filter((r) => r.id !== x.dataset.retirer) });
                enregistrer(); peindre();
                return;
            }
            const b = e.target.closest('[data-sens]');
            if (!b) return;
            const i = +b.dataset.i, sens = +b.dataset.sens, j = i + sens;
            [etat.ordre[i], etat.ordre[j]] = [etat.ordre[j], etat.ordre[i]];
            enregistrer(); peindre({ i: j, sens });
        });
        peindre();
        MH.feuille({ titre: 'Personnaliser l’accueil', hauteur: 'filtres', contenu: corps, actions: [
            { libelle: 'Rétablir', onClick: () => { etat = valider(null); enregistrer(); peindre(); } },
            { libelle: 'Terminé', principal: true, onClick: (f) => f?.fermer?.() }] });
    }

    appliquer();   // avant le premier affichage : les blocs ne sautent pas
    document.addEventListener('DOMContentLoaded', async () => {
        document.querySelectorAll('[data-accueil-blocs]').forEach((b) => b.addEventListener('click', ouvrir));
        await (window.API?.ready || Promise.resolve());
        recevoir();
    });
    window.MHAccueilBlocs = Object.assign(window.MHAccueilBlocs || {}, { valider, titreRayon, contenuRayon, TYPES, rayons: () => etat.rayons });
})();
