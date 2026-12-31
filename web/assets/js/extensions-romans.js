// extensions-romans.js — chercher, installer et retirer des extensions LNReader (SRC-14)
//
// La feuille s'ouvre depuis la carte « Extensions de romans » de la page
// Sources. Chargée par `MH.charger` au premier clic.
(function () {
    'use strict';
    const texteErreur = (e) => (e && e.data && e.data.error) || MH.messageErreur(e, { onRetry: null }).titre;
    const PAR_LOT = 60;
    const langue = (l) => (l === 'multi' ? 'Plusieurs langues' : window.MHSourceActuelle.langue(l));
    const plat = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const hote = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };

    /** `change` : prévenir la carte qu'une extension est venue ou partie. */
    async function ouvrir(change) {
        const corps = document.createElement('div');
        corps.className = 'mihon-feuille';
        corps.innerHTML = MH.html`
            <div class="romans-ajout" hidden>
                <button type="button" class="btn btn-primary">Ajouter le catalogue</button>
                <p class="serveur-aide">Le catalogue public de LNReader, tenu par des bénévoles et sans lien avec Inko. Une extension est un programme : elle tourne à part, sans accès à tes fichiers. Beaucoup de ces sites publient des traductions de fans, à toi de vérifier ce que permet ton pays.</p>
                <p class="champ-erreur" role="alert"></p>
            </div>
            <div class="mihon-filtres" hidden>
                <input type="search" class="champ" placeholder="Chercher une extension" aria-label="Chercher une extension" autocomplete="off">
                <select class="champ" aria-label="Langue"></select>
            </div>
            <div class="mihon-etat" role="status"></div>
            <ul class="mihon-liste"></ul>
            <button type="button" class="btn btn-secondary" data-plus hidden>Afficher la suite</button>
            <button type="button" class="btn btn-ghost" data-enlever hidden>Retirer le catalogue</button>`;
        const q = (s) => /** @type {any} */ (corps.querySelector(s));
        const recherche = q('.mihon-filtres input'), choix = q('.mihon-filtres select'), liste = q('.mihon-liste'), info = q('.mihon-etat'), err = q('.champ-erreur');
        let d = { catalogue: false, extensions: [], panne: '' }, montrees = PAR_LOT;
        const f = MH.feuille({ titre: 'Extensions de romans', hauteur: 'edition', contenu: corps, actionTete: { libelle: 'Actualiser', onClick: () => charger(true) }, actions: [{ libelle: 'Terminer', principal: true, onClick: () => f.fermer() }]});

        function recevoir(neuf) {
            d = neuf;
            q('.romans-ajout').hidden = d.catalogue;
            q('[data-enlever]').hidden = !d.catalogue;
            q('.mihon-filtres').hidden = !d.extensions.length;
            const vues = [...new Set(d.extensions.map((x) => x.langue))].sort((a, b) => langue(a).localeCompare(langue(b), 'fr'));
            const avant = choix.value;
            choix.innerHTML = MH.html`<option value="">Toutes les langues</option>${vues.map((l) => MH.html`<option value="${l}">${langue(l)}</option>`)}`;
            choix.value = vues.includes(avant) ? avant : '';
            filtrer();
        }
        /** Les installées d'abord, puis la langue de l'app, le français, l'anglais, puis le reste. */
        function filtrer() {
            const t = plat(recherche.value), l = choix.value;
            const miennes = [String(document.documentElement.lang || 'fr').slice(0, 2), 'fr', 'en'];
            const rang = (x) => (x.maj ? 0 : x.installee ? 1 : miennes.includes(x.langue) ? 2 + miennes.indexOf(x.langue) : 5);
            const vues = d.extensions.filter((x) => (!l || x.langue === l) && (!t || plat(x.nom + ' ' + hote(x.site)).includes(t))).sort((a, b) => rang(a) - rang(b));
            info.textContent = d.panne || (!d.extensions.length ? '' : vues.length ? `${vues.length} extension${vues.length > 1 ? 's' : ''}` : 'Aucune extension à ce nom.');
            liste.innerHTML = MH.html`${vues.slice(0, montrees).map(ligne)}`;
            q('[data-plus]').hidden = vues.length <= montrees;
        }
        const ligne = (x) => MH.html`<li>
            <div class="mihon-meta"><strong>${x.nom}</strong><small>${[langue(x.langue), hote(x.site), `v${x.version}`].filter(Boolean).join(' · ')}</small></div>
            ${x.maj ? MH.html`<button type="button" class="btn btn-primary btn-sm" data-agir="majour" data-id="${x.id}" aria-label="Mettre à jour ${x.nom}">Mettre à jour</button>` : ''}
            <button type="button" class="btn ${x.installee ? 'btn-ghost' : 'btn-secondary'} btn-sm" data-agir="${x.installee ? 'retirer' : 'installer'}" data-id="${x.id}" aria-label="${x.installee ? 'Retirer' : 'Installer'} ${x.nom}">${x.installee ? 'Retirer' : 'Installer'}</button>
        </li>`;

        async function charger(frais) {
            info.textContent = 'Chargement des extensions…';
            try { recevoir(await API.sources.romansExtensions(frais)); }
            catch (e) { info.innerHTML = ''; MH.poserEtatErreur(info, e, { onRetry: () => charger(frais) }); }
        }
        q('.romans-ajout button').addEventListener('click', async () => {
            const b = q('.romans-ajout button');
            err.textContent = ''; b.disabled = true; b.textContent = 'Lecture du catalogue…';
            try { recevoir(await API.sources.romansCatalogue(true)); }
            catch (e) { err.textContent = texteErreur(e); }
            b.disabled = false; b.textContent = 'Ajouter le catalogue';
        });
        q('[data-enlever]').addEventListener('click', async () => {
            const b = q('[data-enlever]');
            b.disabled = true;
            try { recevoir(await API.sources.romansCatalogue(false)); MH.toast('Catalogue retiré. Ses extensions installées restent.'); }
            catch (e) { MH.toastErreur(e); }
            b.disabled = false;
        });
        liste.addEventListener('click', async (e) => {
            const b = /** @type {any} */ (e.target).closest('[data-agir]');
            if (!b || b.disabled) return;
            const x = d.extensions.find((y) => y.id === b.dataset.id), action = b.dataset.agir;
            b.disabled = true; b.textContent = action === 'retirer' ? 'Retrait…' : 'Installation…';
            try {
                await API.sources.romansAgir(x.id, action);
                change();
                window.MHSources?.rendre();
                MH.toast(action === 'retirer' ? `« ${x.nom} » retirée` : action === 'majour' ? `« ${x.nom} » mise à jour` : `« ${x.nom} » est dans ton catalogue`);
                recevoir(await API.sources.romansExtensions(false));
            } catch (er) { MH.toast(texteErreur(er), 5200); filtrer(); }   // la raison exacte : « … ne se charge pas : … »
        });
        recherche.addEventListener('input', () => { montrees = PAR_LOT; filtrer(); });
        choix.addEventListener('change', () => { montrees = PAR_LOT; filtrer(); });
        q('[data-plus]').addEventListener('click', () => { montrees += PAR_LOT; filtrer(); });
        await charger(false);
    }

    window.MHExtensionsRomans = { ouvrir };
})();
