// ============================================================
// suivi-fiche.js — la fenêtre de suivi d'une série (SUI-03)
// ------------------------------------------------------------
// Fiche série › ⋯ › « Suivi sur les services » : pour chaque service connecté,
// la fiche associée et l'entrée telle que le service la voit — statut,
// chapitre, volume, note, dates, relectures (seulement ce qu'il garde).
// « Reprendre d'Inko » remplit avec la progression d'ici ; rien ne part tant
// qu'on n'a pas enregistré.
// Pas encore associée : on cherche le titre sur le service et on choisit.
// ============================================================
(function () {
    'use strict';
    window.MH = window.MH || {};

    const el = (tag, props = {}, ...enfants) => {
        const n = document.createElement(tag);
        for (const [k, v] of Object.entries(props)) {
            if (k === 'dataset') Object.assign(n.dataset, v);
            else if (k in n) n[k] = v; else n.setAttribute(k, v);
        }
        n.append(...enfants.filter((x) => x != null));
        return n;
    };

    /**
     * @param {{ manga: {id:string,title:string}, source: string, inko: {statut?:string, chapitre?:number|null, note?:number|null} }} o
     */
    async function ouvrir(o) {
        const corps = el('div', { className: 'sf' });
        const f = MH.feuille({ titre: 'Suivi sur les services', hauteur: 'edition', contenu: corps,
            actions: [{ libelle: 'Fermer', onClick: (x) => x.fermer() }] });
        corps.append(el('p', { className: 'sf-attente' }, 'Chargement…'));
        let services, liens;
        try {
            [services, liens] = await Promise.all([MH.suivi.connectes(), API.suivi.liens(o.manga.id, o.source).then((r) => r.liens || [])]);
        } catch (e) {
            corps.replaceChildren(el('p', { className: 'sf-erreur', role: 'alert' }, MH.suivi.texte(e)));
            return f;
        }
        corps.replaceChildren();
        if (!services.length) {
            corps.append(el('p', { className: 'sf-vide' }, 'Aucun service de suivi n’est connecté. ',
                el('a', { href: 'parametres.html#cardComptes' }, 'En connecter un dans les paramètres'), '.'));
            return f;
        }
        const onglets = el('div', { className: 'sf-onglets', role: 'tablist', 'aria-label': 'Services' });
        const panneau = el('div', { className: 'sf-panneau', role: 'tabpanel', tabIndex: -1 });
        corps.append(services.length > 1 ? onglets : '', panneau);
        const choisir = (s) => {
            for (const b of onglets.children) b.setAttribute('aria-selected', String(b.dataset.service === s.id));
            panneau.setAttribute('aria-label', s.nom);
            const lien = liens.find((l) => l.service === s.id);
            if (lien) afficherEntree(panneau, s, lien, o, (l) => { liens = liens.filter((x) => x.service !== s.id).concat(l ? [l] : []); choisir(s); });
            else afficherRecherche(panneau, s, o, (l) => { liens = liens.filter((x) => x.service !== s.id).concat([l]); choisir(s); });
        };
        for (const s of services) {
            const b = el('button', { type: 'button', className: 'sf-onglet', role: 'tab', dataset: { service: s.id } }, s.nom);
            b.addEventListener('click', () => choisir(s));
            onglets.append(b);
        }
        choisir(services[0]);
        return f;
    }

    // ── Pas encore associée : chercher la fiche ──
    function afficherRecherche(zone, s, o, surLien) {
        const champ = el('input', { type: 'search', className: 'set-input sf-cherche', value: o.manga.title, 'aria-label': `Titre à chercher sur ${s.nom}` });
        const bouton = el('button', { type: 'submit', className: 'btn btn-secondary btn-sm' }, 'Chercher');
        const form = el('form', { className: 'sf-form-cherche' }, champ, bouton);
        const liste = el('ul', { className: 'sf-resultats', 'aria-live': 'polite' });
        zone.replaceChildren(el('p', { className: 'sf-note' }, `Cette série n’est pas encore associée à une fiche ${s.nom}. Choisis la bonne :`), form, liste);
        const lancer = async () => {
            liste.replaceChildren(el('li', { className: 'sf-attente' }, 'Recherche…'));
            try {
                const r = (await API.suivi.chercher(s.id, champ.value)).resultats || [];
                liste.replaceChildren();
                if (!r.length) liste.append(el('li', { className: 'sf-attente' }, 'Aucune fiche trouvée. Essaie un autre titre.'));
                for (const x of r) {
                    const choix = el('button', { type: 'button', className: 'btn btn-ghost btn-sm' }, 'Associer');
                    choix.addEventListener('click', async () => {
                        choix.disabled = true;
                        try {
                            await API.suivi.lier(s.id, { mangaId: o.manga.id, source: o.source, distantId: x.id, distantTitre: x.titre });
                            surLien({ service: s.id, distant_id: x.id, distant_titre: x.titre });
                        } catch (e) { MH.toastErreur(e); choix.disabled = false; }
                    });
                    liste.append(el('li', { className: 'sf-resultat' },
                        el('span', { className: 'sf-resultat-titre' }, x.titre + (x.annee ? ` (${x.annee})` : '')), choix));
                }
            } catch (e) { liste.replaceChildren(el('li', { className: 'sf-erreur', role: 'alert' }, MH.suivi.texte(e))); }
        };
        form.addEventListener('submit', (e) => { e.preventDefault(); lancer(); });
        lancer();
    }

    // ── Associée : l'entrée, modifiable ──
    async function afficherEntree(zone, s, lien, o, surLien) {
        const tete = el('div', { className: 'sf-fiche' },
            el('span', {}, 'Fiche : ', el('strong', {}, lien.distant_titre || `#${lien.distant_id}`)));
        const changer = el('button', { type: 'button', className: 'btn btn-ghost btn-sm' }, 'Changer de fiche');
        changer.addEventListener('click', () => afficherRecherche(zone, s, o, surLien));
        const delier = el('button', { type: 'button', className: 'btn btn-ghost btn-sm' }, 'Dissocier');
        delier.addEventListener('click', async () => {
            try { await API.suivi.lier(s.id, { mangaId: o.manga.id, source: o.source, distantId: null }); surLien(null); }
            catch (e) { MH.toastErreur(e); }
        });
        tete.append(el('span', { className: 'sf-fiche-actions' }, changer, delier));
        const form = el('form', { className: 'sf-form' });
        const message = el('p', { className: 'sf-message', role: 'status' });
        zone.replaceChildren(tete, el('p', { className: 'sf-attente' }, `Lecture de l’entrée sur ${s.nom}…`));
        let entree;
        try { entree = (await API.suivi.lire(s.id, lien.distant_id)).entree; }
        catch (e) { zone.replaceChildren(tete, el('p', { className: 'sf-erreur', role: 'alert' }, MH.suivi.texte(e))); return; }

        const champs = {};
        for (const c of s.capacites) {
            const id = `sf-${s.id}-${c}`;
            let input;
            if (c === 'statut') {
                input = el('select', { id, name: c, className: 'set-input' },
                    ...Object.entries(MH.suivi.STATUTS).map(([v, l]) => el('option', { value: v }, l)));
            } else if (c === 'debut' || c === 'fin') {
                input = el('input', { id, name: c, type: 'date', className: 'set-input' });
            } else {
                input = el('input', { id, name: c, type: 'number', min: '0', step: c === 'note' ? '0.5' : '1', max: c === 'note' ? '10' : '100000', inputMode: c === 'note' ? 'decimal' : 'numeric', className: 'set-input' });
            }
            champs[c] = input;
            form.append(el('label', { className: 'sf-champ', htmlFor: id }, el('span', {}, MH.suivi.CHAMPS[c] + (c === 'note' ? ' (sur 10)' : '')), input));
        }
        const remplir = (e) => {
            for (const [c, input] of Object.entries(champs)) {
                const v = e ? e[c] : null;
                input.value = v == null ? (c === 'statut' ? 'reading' : '') : String(v);
            }
        };
        remplir(entree);
        const pied = el('div', { className: 'sf-pied' });
        const reprendre = el('button', { type: 'button', className: 'btn btn-ghost btn-sm' }, 'Reprendre d’Inko');
        reprendre.addEventListener('click', () => {
            const i = o.inko || {};
            if (champs.statut && i.statut) champs.statut.value = i.statut;
            if (champs.chapitre && i.chapitre != null) champs.chapitre.value = String(i.chapitre);
            if (champs.note && i.note != null) champs.note.value = String(i.note);
            message.textContent = 'Valeurs d’Inko reprises : enregistre pour les envoyer.';
        });
        const enregistrer = el('button', { type: 'submit', className: 'btn btn-primary btn-sm' }, `Enregistrer sur ${s.nom}`);
        pied.append(reprendre, enregistrer);
        form.append(pied, message);
        form.addEventListener('submit', async (ev) => {
            ev.preventDefault();
            enregistrer.disabled = true;
            message.textContent = 'Envoi…';
            const e = {};
            for (const [c, input] of Object.entries(champs)) e[c] = input.value === '' ? null : (c === 'statut' || c === 'debut' || c === 'fin' ? input.value : Number(input.value));
            try {
                const r = await API.suivi.ecrire(s.id, lien.distant_id, e);
                if (r && r.entree) remplir(r.entree);
                message.textContent = `Enregistré sur ${s.nom}.`;
            } catch (err) { message.textContent = MH.suivi.texte(err); }
            finally { enregistrer.disabled = false; }
        });
        if (!entree) message.textContent = `Pas encore dans ta liste ${s.nom} : enregistrer l’y ajoutera.`;
        zone.replaceChildren(tete, form);
    }

    window.MH.suiviFiche = { ouvrir };
})();
