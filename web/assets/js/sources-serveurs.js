// sources-serveurs.js — « Mes serveurs » sur la page Sources (SRC-12)
//
// Komga, Kavita, Suwayomi ou un catalogue de livres OPDS : une adresse, une clé
// s'il en faut une, et leurs œuvres rejoignent le catalogue. Rien n'est gardé avant que le serveur ait répondu. Suwayomi
// porte ses propres sources : on choisit celles qu'on veut voir ici.
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const TYPES = {
        komga: { nom: 'Komga', port: 25600, cle: 'Clé d’API', aide: 'Dans Komga, elle se crée depuis ton compte.' },
        kavita: { nom: 'Kavita', port: 5000, cle: 'Clé d’API', aide: 'Dans Kavita, elle est dans les réglages de ton compte.' },
        suwayomi: { nom: 'Suwayomi', port: 4567, compte: true, aide: 'À remplir seulement si ton serveur demande un mot de passe.' },
        opds: { nom: 'Livres (OPDS)', compte: true, exemple: 'http://192.168.1.20:8083/opds', aide: 'Calibre-Web, COPS ou une bibliothèque en ligne. L’adresse du catalogue finit souvent par /opds. L’identifiant et le mot de passe sont facultatifs.' },
    };
    // Le motif du serveur dit quoi corriger ; le bouton du formulaire relance.
    const texteErreur = (e) => (e && e.data && e.data.error) || MH.messageErreur(e, { onRetry: null }).titre;
    const pluriel = (n) => `${n} source${n > 1 ? 's' : ''} choisie${n > 1 ? 's' : ''}`;

    function peindre(serveurs) {
        $('serveursListe').innerHTML = MH.html`${serveurs.map((s) => MH.html`<li class="serveur">
            <span class="serveur-lettre" aria-hidden="true">${(s.nom || '?')[0].toUpperCase()}</span>
            <div class="serveur-meta">
                <div class="serveur-nom">${s.nom}</div>
                <div class="serveur-detail">${s.nom === s.typeNom ? '' : `${s.typeNom} · `}${s.url.replace(/^https?:\/\//, '')}${s.type === 'suwayomi' ? ` · ${pluriel(s.sources)}` : ''}</div>
            </div>
            ${s.type === 'suwayomi' ? MH.html`<button type="button" class="btn btn-ghost btn-sm" data-extensions="${s.id}" aria-label="Extensions de ${s.nom}">Extensions</button>` : ''}
            <button type="button" class="btn btn-ghost btn-sm" data-modifier="${s.id}" aria-label="Modifier ${s.nom}">Modifier</button>
            <button type="button" class="btn btn-ghost btn-sm" data-retirer="${s.id}" aria-label="Retirer ${s.nom}">Retirer</button>
        </li>`)}`;
        $('serveursAide').hidden = serveurs.length > 0;
        const trouver = (id) => serveurs.find((s) => s.id === id);
        $('serveursListe').querySelectorAll('[data-extensions]').forEach((b) => b.addEventListener('click', () => window.MHMihon.ouvrir(b.dataset.extensions)));
        $('serveursListe').querySelectorAll('[data-modifier]').forEach((b) => b.addEventListener('click', () => ouvrir(trouver(b.dataset.modifier))));
        $('serveursListe').querySelectorAll('[data-retirer]').forEach((b) => b.addEventListener('click', () => retirer(trouver(b.dataset.retirer))));
    }
    async function charger() {
        $('serveursEtat').innerHTML = '';
        // Le moteur du hub a sa propre place, plus haut (sources-mihon.js).
        try { peindre((await API.sources.serveurs()).filter((s) => !s.interne)); }
        catch (e) { MH.poserEtatErreur($('serveursEtat'), e, { onRetry: charger }); }
    }
    const rafraichir = () => Promise.all([charger(), window.MHSources?.rendre()]);

    async function retirer(s) {
        const ok = await MH.confirm(`Retirer « ${s.nom} » ?`, { message: `${s.type === 'opds' ? 'Ses livres' : 'Ses séries'} restent dans ta bibliothèque, mais ne s’ouvriront plus. Rien n’est effacé sur ton serveur.`, danger: true, okText: 'Retirer' });
        if (!ok) return;
        try { await API.sources.serveurRetirer(s.id); MH.toast(`« ${s.nom} » retiré`); await rafraichir(); }
        catch (e) { MH.toastErreur(e); }
    }

    function ouvrir(s = null) {
        const corps = document.createElement('form');
        corps.className = 'serveur-form';
        corps.noValidate = true;
        corps.innerHTML = MH.html`
            <fieldset class="serveur-types" ${s ? MH.brut('hidden') : ''}><legend>Quel serveur ?</legend>
                ${Object.entries(TYPES).map(([id, t]) => MH.html`<label><input type="radio" name="type" value="${id}" ${(s ? s.type : 'komga') === id ? MH.brut('checked') : ''}><span>${t.nom}</span></label>`)}
            </fieldset>
            <label>Adresse<input class="champ" name="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" value="${s ? s.url : ''}" required></label>
            <label data-compte>Identifiant<input class="champ" name="utilisateur" autocomplete="off" autocapitalize="off" value="${s ? s.utilisateur : ''}"></label>
            <label><span data-libelle-cle></span><input class="champ" type="password" name="secret" autocomplete="new-password" placeholder="${s ? 'Inchangé' : ''}"></label>
            <p class="serveur-aide"><span data-aide></span> <a href="aide.html#relier-mon-serveur-suwayomi-komga-ou-kavita">Mode d’emploi</a></p>
            <label>Nom affiché<input class="champ" name="nom" maxlength="60" autocomplete="off" value="${s ? s.nom : ''}"></label>
            <p class="champ-erreur" role="alert"></p>
            <button type="submit" hidden tabindex="-1" aria-hidden="true"></button>`;
        const err = corps.querySelector('.champ-erreur');
        const adapter = () => {
            const t = TYPES[corps.type.value];
            corps.querySelector('[data-compte]').hidden = !t.compte;
            corps.querySelector('[data-libelle-cle]').textContent = t.cle || 'Mot de passe';
            corps.querySelector('[data-aide]').textContent = t.aide;
            corps.url.placeholder = t.exemple || `http://192.168.1.20:${t.port}`;
            corps.nom.placeholder = t.exemple ? 'Ma bibliothèque' : t.nom;
        };
        corps.querySelectorAll('[name="type"]').forEach((r) => r.addEventListener('change', adapter));
        adapter();

        const saisie = () => ({
            ...(s ? { id: s.id } : {}), type: corps.type.value, url: corps.url.value.trim(), nom: corps.nom.value.trim(),
            secret: corps.secret.value, utilisateur: TYPES[corps.type.value].compte ? corps.utilisateur.value.trim() : '',
        });
        let f = null, enCours = false;
        async function valider() {
            if (enCours) return;
            const b = document.querySelector('.mh-feuille-pied [data-f="0"]');
            enCours = true; err.textContent = '';
            if (b) { b.disabled = true; b.textContent = 'Connexion…'; }
            try {
                const v = saisie();
                if (v.type === 'suwayomi') {
                    const r = await API.sources.serveurEssayer(v);
                    f.fermer();
                    setTimeout(() => choisir(v, r.sources || []), 240);   // l'une descend, puis l'autre monte
                } else await garder(v, f);
            } catch (e) { err.textContent = texteErreur(e); }
            finally { enCours = false; if (b) { b.disabled = false; b.textContent = 'Connecter'; } }
        }
        corps.addEventListener('submit', (e) => { e.preventDefault(); valider(); });
        f = MH.feuille({ titre: s ? `Modifier « ${s.nom} »` : 'Connecter un serveur', hauteur: 'filtres', contenu: corps, actions: [{ libelle: 'Connecter', principal: true, onClick: valider }] });
        setTimeout(() => corps.url.focus(), 160);
    }

    async function garder(v, f) {
        if (v.garder) { await v.garder(v.sources); f.fermer(); MH.toast('Sources mises à jour'); window.MHSources?.rendre(); return; }
        const { interne, ...envoi } = v;
        const { serveur } = await API.sources.serveurAjouter(envoi);
        f.fermer();
        if (interne) { MH.toast('Sources mises à jour'); await rafraichir(); return; }
        MH.toast(`« ${serveur.nom} » est connecté. ${serveur.type === 'opds' ? 'Ses livres' : 'Ses séries'} sont dans le catalogue.`, 5000);
        await rafraichir();
    }

    /** Suwayomi : les sources à montrer. Au premier passage, celles en français et en anglais. */
    function choisir(v, sources) {
        const deja = sources.some((x) => x.choisie);
        const cochees = new Set(sources.filter((x) => (deja ? x.choisie : !x.nsfw && ['fr', 'en', 'multi'].includes(x.lang))).map((x) => x.id));
        const corps = document.createElement('div');
        corps.className = 'serveur-form';
        corps.innerHTML = MH.html`
            <p class="serveur-aide">${v.interne ? 'Coche les sources que tu veux voir dans Inko.' : sources.length ? 'La bibliothèque de ton serveur est toujours ajoutée. Coche en plus les sources que tu veux voir dans Inko.' : 'Ton serveur n’a encore aucune source installée : seule sa bibliothèque sera ajoutée.'}</p>
            <input type="search" class="champ" placeholder="Chercher une source" aria-label="Chercher une source" ${sources.length > 8 ? '' : MH.brut('hidden')}>
            <ul class="serveur-sources">${sources.map((x) => MH.html`<li><label><input type="checkbox" value="${x.id}" ${cochees.has(x.id) ? MH.brut('checked') : ''}><span>${x.nom}</span><small>${x.lang}${x.nsfw ? ' · 18+' : ''}</small></label></li>`)}</ul>
            <p class="serveur-compte" role="status"></p><p class="champ-erreur" role="alert"></p>`;
        const compter = () => { corps.querySelector('.serveur-compte').textContent = sources.length ? pluriel(cochees.size) : ''; };
        corps.querySelector('ul').addEventListener('change', (e) => { if (e.target.checked) cochees.add(e.target.value); else cochees.delete(e.target.value); compter(); });
        corps.querySelector('[type="search"]').addEventListener('input', (e) => {
            const q = e.target.value.trim().toLowerCase();
            corps.querySelectorAll('.serveur-sources li').forEach((li) => { li.hidden = !li.textContent.toLowerCase().includes(q); });
        });
        compter();
        const f = MH.feuille({ titre: v.interne ? 'Sources des extensions' : 'Sources de ton serveur', hauteur: 'filtres', contenu: corps, actions: [{ libelle: 'Terminer', principal: true, onClick: async () => {
            try { await garder({ ...v, sources: [...cochees] }, f); }
            catch (e) { corps.querySelector('.champ-erreur').textContent = texteErreur(e); }
        } }] });
    }

    /** Les sources d'un Suwayomi déjà connecté, à montrer ou non dans Inko. */
    async function choisirSources(id) {
        const s = (await API.sources.serveurs()).find((x) => x.id === id);
        if (!s) return;
        const v = { id: s.id, type: s.type, url: s.url, nom: s.nom, utilisateur: s.utilisateur, secret: '', interne: s.interne };
        choisir(v, (await API.sources.serveurEssayer(v)).sources || []);
    }
    window.MHServeurs = { choisirSources, choisir, recharger: () => charger() };

    document.addEventListener('DOMContentLoaded', async () => {
        await (window.API?.ready || Promise.resolve());
        // Le téléphone sans hub n'a personne pour garder la clé et relayer les images.
        if (API.user?.role !== 'admin' || !$('serveurs') || (window.INKO_AUTONOME && !window.INKO_HUB)) return;
        $('serveurs').hidden = false;
        $('btnServeur').addEventListener('click', () => ouvrir());
        charger();
    });
})();
