// extensions-mihon.js — chercher, installer et retirer des extensions (SRC-13)
//
// La feuille s'ouvre depuis la carte « Extensions Mihon » de la page Sources, et
// depuis un serveur Suwayomi déjà connecté (« Mes serveurs »). Chargée par
// `MH.charger` au premier clic.
(function () {
    'use strict';
    const texteErreur = (e) => (e && e.data && e.data.error) || MH.messageErreur(e, { onRetry: null }).titre;
    const PAR_LOT = 60;
    const langue = (l) => (l === 'multi' ? 'Plusieurs langues' : window.MHSourceActuelle.langue(l));
    const plat = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    /** Les langues qu'on veut lire : celle de l'app, le français, l'anglais, et celle qu'on filtre. */
    const langues = (choisie) => [...new Set([String(document.documentElement.lang || 'fr').slice(0, 2), 'fr', 'en', ...(choisie && choisie !== 'multi' ? [choisie.split('-')[0]] : [])])];

    // Le dépôt public où Mihon et Komikku trouvent presque toutes leurs extensions.
    // Il s'ajoute à la première ouverture ; retiré, il ne revient que si on le demande.
    // Inko n'en héberge rien, et chaque extension reste signée par lui.
    const COMMUN = 'https://github.com/keiyoushi/extensions/raw/repo/index.pb';
    const estCommun = (url) => /^https:\/\/([\w-]+\.)*github(usercontent)?\.com\/keiyoushi\/extensions\//.test(url);
    const refus = (id) => `inko_mihon_sans_commun:${id}`;
    const refuse = (id) => { try { return localStorage.getItem(refus(id)) === '1'; } catch (e) { return true; } };
    const noterRefus = (id, non) => { try { if (non) localStorage.setItem(refus(id), '1'); else localStorage.removeItem(refus(id)); } catch (e) { /* stockage coupé : le bouton reste */ } };

    /**
     * `change` : prévenir la carte du moteur qu'une source est venue ou partie.
     * `complet` : le moteur est celui d'Inko, le catalogue commun s'y ajoute seul.
     * Le serveur Suwayomi de quelqu'un ne reçoit rien sans un clic.
     */
    async function ouvrir(id, change, complet = false) {
        const corps = document.createElement('div');
        corps.className = 'mihon-feuille';
        corps.innerHTML = MH.html`
            <details class="mihon-depots"><summary>Dépôts</summary>
                <ul></ul>
                <form novalidate>
                    <label>Adresse du dépôt<input class="champ" type="url" name="url" inputmode="url" placeholder="https://" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
                    <button type="submit" class="btn btn-secondary">Ajouter</button>
                </form>
                <button type="button" class="btn btn-secondary" data-commun hidden>Ajouter le catalogue de Mihon</button>
                <p class="serveur-aide">La même adresse que dans Mihon ou Komikku. Une extension est un programme : n’ajoute que des dépôts en qui tu as confiance.</p>
                <p class="champ-erreur" role="alert"></p>
            </details>
            <div class="mihon-filtres" hidden>
                <input type="search" class="champ" placeholder="Chercher une extension" aria-label="Chercher une extension" autocomplete="off">
                <select class="champ" aria-label="Langue"></select>
            </div>
            <div class="mihon-etat" role="status">Chargement des extensions…</div>
            <ul class="mihon-liste"></ul>
            <button type="button" class="btn btn-secondary" data-plus hidden>Afficher la suite</button>`;
        const q = (s) => /** @type {any} */ (corps.querySelector(s));
        const recherche = q('.mihon-filtres input'), choix = q('.mihon-filtres select'), liste = q('.mihon-liste'), info = q('.mihon-etat'), err = q('.champ-erreur');
        let d = { depots: [], extensions: [] }, montrees = PAR_LOT;
        const f = MH.feuille({ titre: 'Extensions', hauteur: 'edition', contenu: corps, actionTete: { libelle: 'Actualiser', onClick: () => charger(true) }, actions: [{ libelle: 'Terminer', principal: true, onClick: () => f.fermer() }]});

        function recevoir(neuf) {
            d = neuf;
            q('.mihon-depots ul').innerHTML = MH.html`${d.depots.map((x) => MH.html`<li><div><strong>${x.nom}</strong><small>${x.url}</small></div><button type="button" class="btn btn-ghost btn-sm" data-depot="${x.url}" aria-label="Retirer ${x.nom}">Retirer</button></li>`)}`;
            q('.mihon-depots').open = !d.depots.length;
            q('[data-commun]').hidden = d.depots.some((x) => estCommun(x.url));
            q('.mihon-filtres').hidden = !d.extensions.length;
            const vues = [...new Set(d.extensions.map((x) => x.lang))].sort((a, b) => langue(a).localeCompare(langue(b), 'fr'));
            const avant = choix.value;
            choix.innerHTML = MH.html`<option value="">Toutes les langues</option>${vues.map((l) => MH.html`<option value="${l}">${langue(l)}</option>`)}`;
            choix.value = vues.includes(avant) ? avant : '';
            filtrer();
        }
        /** Les installées d'abord, puis ma langue, puis le reste. */
        function filtrer() {
            const t = plat(recherche.value), l = choix.value, miennes = langues(l);
            const rang = (x) => (x.maj ? 0 : x.installee ? 1 : miennes.includes(x.lang) ? 2 : x.lang === 'multi' ? 3 : 4);
            const vues = d.extensions.filter((x) => (!l || x.lang === l) && (!t || plat(x.nom).includes(t))).sort((a, b) => rang(a) - rang(b));
            info.textContent = !d.depots.length ? 'Ajoute un dépôt pour voir ses extensions.' : !d.extensions.length ? 'Ce dépôt ne propose rien pour l’instant.' : vues.length ? `${vues.length} extension${vues.length > 1 ? 's' : ''}` : 'Aucune extension à ce nom.';
            liste.innerHTML = MH.html`${vues.slice(0, montrees).map(ligne)}`;
            q('[data-plus]').hidden = vues.length <= montrees;
        }
        const ligne = (x) => MH.html`<li>
            ${x.icone ? MH.html`<img src="${API.img(x.icone)}" alt="" width="40" height="40" loading="lazy">` : ''}
            <div class="mihon-meta"><strong>${x.nom}</strong><small>${[langue(x.lang), `v${x.version}`, x.contenu === 'adulte' ? '18+' : '', x.obsolete ? 'Abandonnée par son dépôt' : ''].filter(Boolean).join(' · ')}</small></div>
            ${x.maj ? MH.html`<button type="button" class="btn btn-primary btn-sm" data-agir="majour" data-id="${x.id}" aria-label="Mettre à jour ${x.nom}">Mettre à jour</button>` : ''}
            <button type="button" class="btn ${x.installee ? 'btn-ghost' : 'btn-secondary'} btn-sm" data-agir="${x.installee ? 'retirer' : 'installer'}" data-id="${x.id}" aria-label="${x.installee ? 'Retirer' : 'Installer'} ${x.nom}">${x.installee ? 'Retirer' : 'Installer'}</button>
        </li>`;

        async function ajouterCommun() {
            info.textContent = 'Lecture du catalogue de Mihon…';
            recevoir(await API.sources.extensionsDepot(id, COMMUN));
            noterRefus(id, false);
        }
        async function charger(frais) {
            info.textContent = 'Chargement des extensions…';
            try {
                recevoir(await API.sources.extensionsDe(id, frais));
                if (complet && !d.depots.length && !refuse(id)) await ajouterCommun();
            }
            catch (e) { info.innerHTML = ''; MH.poserEtatErreur(info, e, { onRetry: () => charger(frais) }); }
        }
        liste.addEventListener('click', async (e) => {
            const b = /** @type {any} */ (e.target).closest('[data-agir]');
            if (!b || b.disabled) return;
            const x = d.extensions.find((y) => y.id === b.dataset.id), action = b.dataset.agir;
            b.disabled = true; b.textContent = action === 'retirer' ? 'Retrait…' : 'Installation…';
            try {
                const r = await API.sources.extensionsAgir(id, [x.id], action, langues(choix.value));
                change();
                window.MHSources?.rendre();
                if (action === 'retirer') x.installee = x.maj = false; else { x.installee = true; x.maj = false; }
                MH.toast(r.pleine ? 'Installée, mais le catalogue est plein : 300 sources au plus. Masques-en dans « Gérer ».'
                    : action === 'retirer' ? `« ${x.nom} » retirée` : action === 'majour' ? `« ${x.nom} » mise à jour` : `« ${x.nom} » est dans ton catalogue`);
            } catch (er) { MH.toastErreur(er); }
            filtrer();
        });
        corps.querySelector('form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const champ = q('form input'), b = q('form button');
            err.textContent = ''; b.disabled = true; b.textContent = 'Lecture du dépôt…';
            try { recevoir(await API.sources.extensionsDepot(id, champ.value.trim())); champ.value = ''; }
            catch (er) { err.textContent = texteErreur(er); }
            finally { b.disabled = false; b.textContent = 'Ajouter'; }
        });
        q('[data-commun]').addEventListener('click', async () => {
            const b = q('[data-commun]');
            err.textContent = ''; b.disabled = true;
            try { await ajouterCommun(); } catch (er) { filtrer(); err.textContent = texteErreur(er); }
            b.disabled = false;
        });
        q('.mihon-depots ul').addEventListener('click', async (e) => {
            const b = /** @type {any} */ (e.target).closest('[data-depot]');
            if (!b) return;
            b.disabled = true;
            try { recevoir(await API.sources.extensionsDepot(id, b.dataset.depot, true)); if (estCommun(b.dataset.depot)) noterRefus(id, true); MH.toast('Dépôt retiré. Ses extensions installées restent.'); }
            catch (er) { MH.toastErreur(er); b.disabled = false; }
        });
        recherche.addEventListener('input', () => { montrees = PAR_LOT; filtrer(); });
        choix.addEventListener('change', () => { montrees = PAR_LOT; filtrer(); });
        q('[data-plus]').addEventListener('click', () => { montrees += PAR_LOT; filtrer(); });
        await charger(false);
    }

    /** Arrêter ou retirer le moteur ; `agir` met la carte de la page à jour. */
    function gerer(m, agir) {
        const corps = document.createElement('div');
        corps.className = 'mihon-gerer';
        corps.innerHTML = MH.html`
            <button type="button" class="btn btn-secondary" data-g="sources">Choisir les sources visibles</button>
            <button type="button" class="btn btn-secondary" data-g="arreter">Arrêter le moteur</button>
            <button type="button" class="btn btn-secondary" data-g="retirer">Retirer le moteur</button>
            <p class="serveur-aide">Suwayomi ${m.version}. Le moteur s’arrête tout seul quand tu quittes Inko.</p>`;
        const f = MH.feuille({ titre: 'Extensions Mihon', hauteur: 'rapide', contenu: corps });
        const puis = (g, faire) => corps.querySelector(`[data-g="${g}"]`).addEventListener('click', () => { f.fermer(); setTimeout(faire, 240); });
        puis('sources', () => window.MHServeurs.choisirSources(m.serveur).catch((e) => MH.toastErreur(e)));
        puis('arreter', () => agir('arreter'));
        puis('retirer', async () => {
            const ok = await MH.confirm('Retirer le moteur ?', { message: 'Ses sources quittent le catalogue et la place est rendue. Tes séries restent dans ta bibliothèque, et se rouvriront si tu le réinstalles.', danger: true, okText: 'Retirer' });
            if (ok) agir('retirer');
        });
    }

    window.MHExtensionsMihon = { ouvrir, gerer };
})();
