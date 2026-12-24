// sources-mihon.js — les extensions Mihon, sur la page Sources (SRC-13)
//
// Mihon et Komikku tirent leurs sources de dépôts que la personne ajoute. Ici
// aussi : le hub installe une fois le moteur qui sait lire ces extensions, puis
// on colle l'adresse d'un dépôt et on choisit. La même feuille gère un serveur
// Suwayomi déjà connecté (« Mes serveurs »).
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const texteErreur = (e) => (e && e.data && e.data.error) || MH.messageErreur(e, { onRetry: null }).titre;
    const mo = (n) => Math.round(n / 1048576);
    const EN_COURS = ['telechargement', 'extraction', 'demarrage'];
    const PAR_LOT = 60;
    let suivi = null;

    // ── La carte du moteur ──────────────────────────────────
    async function peindre() {
        clearTimeout(suivi);
        let m;
        try { m = await API.sources.moteurMihon(); }
        catch (e) { $('mihonDetail').textContent = texteErreur(e); $('mihonActions').innerHTML = ''; bouton('Réessayer', peindre); return; }
        const barre = $('mihonAvance'), telecharge = m.phase === 'telechargement';
        barre.hidden = !EN_COURS.includes(m.phase);
        if (telecharge) barre.value = m.taille ? m.recu / m.taille : 0; else barre.removeAttribute('value');
        $('mihonActions').innerHTML = '';
        const dire = (t) => { if ($('mihonDetail').textContent !== t) $('mihonDetail').textContent = t; };
        if (EN_COURS.includes(m.phase)) {
            dire(telecharge ? `Téléchargement : ${mo(m.recu)} Mo sur ${mo(m.taille)}` : m.phase === 'extraction' ? 'Installation…' : 'Démarrage. La première fois, compte une minute.');
            bouton('Annuler', () => agir('arreter'), 'btn-ghost');
            suivi = setTimeout(async () => { await peindre(); }, 1200);
            etat.attendait = true;
            return;
        }
        if (m.phase === 'pret') {
            const s = (await API.sources.serveurs().catch(() => [])).find((x) => x.interne);
            dire(s && s.sources ? `${s.sources} source${s.sources > 1 ? 's' : ''} dans ton catalogue.` : 'Prêt. Ajoute un dépôt, puis choisis tes extensions.');
            bouton('Parcourir les extensions', () => ouvrir(m.serveur));
            bouton('Gérer', () => gerer(m), 'btn-ghost');
            // Le moteur vient de finir de s'installer sous les yeux : la suite s'ouvre.
            if (etat.attendait) { etat.attendait = false; window.MHSources?.rendre(); if (etat.demande) { etat.demande = false; ouvrir(m.serveur); } }
            return;
        }
        etat.attendait = false;
        if (!m.possible) { dire('Ce hub ne peut pas faire tourner les extensions lui-même. Connecte un serveur Suwayomi dans « Mes serveurs », plus bas : ses extensions se gèrent ensuite d’ici.'); return; }
        if (m.phase === 'erreur') { dire(m.erreur); bouton('Réessayer', installer); return; }
        if (m.phase === 'arrete') { dire('À l’arrêt. Ses sources ne sont pas dans le catalogue.'); bouton('Relancer', () => agir('installer')); return; }
        dire(`Les mêmes sources que Mihon et Komikku, à partir des dépôts que tu ajoutes. Un moteur libre, Suwayomi, s’installe d’abord sur ton PC : ${mo(m.taille)} Mo à télécharger.`);
        bouton('Installer', installer);
    }
    const etat = { attendait: false, demande: false };
    function bouton(libelle, clic, classe = 'btn-primary') {
        const b = document.createElement('button');
        b.type = 'button'; b.className = `btn ${classe} btn-sm`; b.textContent = libelle;
        b.addEventListener('click', clic);
        $('mihonActions').appendChild(b);
    }
    async function agir(action) {
        $('mihonActions').querySelectorAll('button').forEach((b) => { b.disabled = true; });
        try { await API.sources.moteurMihonAction(action); } catch (e) { MH.toastErreur(e); }
        await peindre();
        if (action !== 'installer') window.MHSources?.rendre();
    }
    const installer = () => { etat.demande = true; return agir('installer'); };

    function gerer(m) {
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

    // ── La feuille des extensions ───────────────────────────
    const langue = (l) => (l === 'multi' ? 'Plusieurs langues' : window.MHSourceActuelle.langue(l));
    const plat = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    /** Les langues qu'on veut lire : celle de l'app, le français, l'anglais, et celle qu'on filtre. */
    const langues = (choisie) => [...new Set([String(document.documentElement.lang || 'fr').slice(0, 2), 'fr', 'en', ...(choisie && choisie !== 'multi' ? [choisie.split('-')[0]] : [])])];

    async function ouvrir(id) {
        const corps = document.createElement('div');
        corps.className = 'mihon-feuille';
        corps.innerHTML = MH.html`
            <details class="mihon-depots"><summary>Dépôts</summary>
                <ul></ul>
                <form novalidate>
                    <label>Adresse du dépôt<input class="champ" type="url" name="url" inputmode="url" placeholder="https://" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
                    <button type="submit" class="btn btn-secondary">Ajouter</button>
                </form>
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

        async function charger(frais) {
            info.textContent = 'Chargement des extensions…';
            try { recevoir(await API.sources.extensionsDe(id, frais)); }
            catch (e) { info.innerHTML = ''; MH.poserEtatErreur(info, e, { onRetry: () => charger(frais) }); }
        }
        liste.addEventListener('click', async (e) => {
            const b = /** @type {any} */ (e.target).closest('[data-agir]');
            if (!b || b.disabled) return;
            const x = d.extensions.find((y) => y.id === b.dataset.id), action = b.dataset.agir;
            b.disabled = true; b.textContent = action === 'retirer' ? 'Retrait…' : 'Installation…';
            try {
                const r = await API.sources.extensionsAgir(id, [x.id], action, langues(choix.value));
                if (!$('mihon').hidden) peindre();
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
        q('.mihon-depots ul').addEventListener('click', async (e) => {
            const b = /** @type {any} */ (e.target).closest('[data-depot]');
            if (!b) return;
            b.disabled = true;
            try { recevoir(await API.sources.extensionsDepot(id, b.dataset.depot, true)); MH.toast('Dépôt retiré. Ses extensions installées restent.'); }
            catch (er) { MH.toastErreur(er); b.disabled = false; }
        });
        recherche.addEventListener('input', () => { montrees = PAR_LOT; filtrer(); });
        choix.addEventListener('change', () => { montrees = PAR_LOT; filtrer(); });
        q('[data-plus]').addEventListener('click', () => { montrees += PAR_LOT; filtrer(); });
        await charger(false);
    }

    window.MHMihon = { ouvrir };
    document.addEventListener('DOMContentLoaded', async () => {
        await (window.API?.ready || Promise.resolve());
        // Le téléphone sans PC ne peut pas faire tourner ce moteur.
        if (API.user?.role !== 'admin' || !$('mihon') || (window.INKO_AUTONOME && !window.INKO_HUB)) return;
        $('mihon').hidden = false;
        peindre();
    });
})();
