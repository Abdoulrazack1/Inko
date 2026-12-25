// parametres.js — Page Paramètres
(function () {
    'use strict';

    const toast = (m, duree) => window.MH?.toast(m, duree);

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('parametres');
        // Avant d'attendre le hub : un bouton touché dès l'affichage doit agir.
        initSegments();
        await (window.API?.ready || Promise.resolve());
        renderAccount();
        initAccent();
        brancherApparence();
        brancherReglagesFichier();
        brancherRaz();
        brancherRechercheReglages();
        bindData();
        bindConnections();
        // Charge les settings serveur si connecté (override le local)
        //
        // Sauf ce que l'utilisateur vient de changer. La page s'affiche
        // d'abord sur le stockage local, PUIS ce chargement écrasait TOUTES
        // les préférences et re-synchronisait les segments : un clic donné
        // avant l'arrivée de la réponse était annulé sous les doigts, sans
        // rien dire. Vérifié dans le navigateur — cliquer « Double » juste
        // après l'ouverture laissait « Défilement » actif et `readMode` à
        // « scroll » ; la même page posée, le bouton marche.
        //
        // En boucle locale la fenêtre dure quelques dizaines de millisecondes
        // — assez pour que l'audit des contrôles déclare « Double » INERTE.
        // Sur un hub distant elle dure le temps d'un aller-retour, et c'est
        // l'utilisateur qui perd son réglage.
        if (API.isLoggedIn()) {
            try {
                const s = await API.me.settings();
                Object.entries(s).forEach(([k, v]) => {
                    if (!TOUCHEES.has(k)) window.Storage.setPref(k, v);
                });
                if (s.theme && !TOUCHEES.has('theme')) window.Theme.apply(s.theme);
                if (s.densite && !TOUCHEES.has('densite')) window.Theme.applyDensite(s.densite);
                initSegments(); // re-sync l'état actif
                if (!TOUCHEES.has('accent')) initAccent();
            } catch (e) { window.MH?.err?.('parametres.js', e); }
        }
    });

    // ── Chercher un réglage ──────────────────────────────────
    //
    // Vingt-sept réglages répartis sur neuf cartes. Au-delà d'une dizaine on
    // ne parcourt plus une page de réglages : on y cherche quelque chose
    // qu'on sait exister, et qu'on ne retrouve pas.
    //
    // Le filtre porte sur le libellé ET sur la description, parce qu'on
    // retient souvent ce qu'un réglage FAIT plutôt que son nom — « double
    // page » se trouve ainsi par « planche ».
    //
    // Deux précautions :
    //
    //   · les accents sont pliés dans les DEUX sens. « reglage » trouve
    //     « réglage », et « réglage » trouve « reglage » : on ne sait jamais
    //     lequel des deux l'utilisateur tapera ;
    //   · l'attribut `hidden` n'est JAMAIS touché. Il appartient à
    //     l'application, qui s'en sert pour les réglages propres au tactile.
    //     Les confondre ferait apparaître, au premier mot cherché, des
    //     réglages sans effet sur cet appareil.
    const plier = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

    function brancherRechercheReglages() {
        const champ = document.getElementById('setSearch');
        const croix = document.getElementById('setSearchClear');
        const vide  = document.getElementById('setSearchEmpty');
        if (!champ) return;

        const cartes = [...document.querySelectorAll('.set-card')];
        const filtrer = () => {
            const q = plier(champ.value.trim());
            if (croix) croix.hidden = !q;
            // On cherche dans toutes les rubriques, pas seulement dans celle qui est ouverte.
            document.querySelector('.set-wrap')[q ? 'setAttribute' : 'removeAttribute']('data-cherche', '');

            let trouves = 0;
            for (const carte of cartes) {
                const lignes = [...carte.querySelectorAll('.set-row')];
                let visiblesIci = 0;
                for (const ligne of lignes) {
                    // Une ligne que l'application masque reste masquée, quoi
                    // qu'on cherche.
                    if (ligne.hidden) { ligne.classList.remove('sr-filtre'); continue; }
                    const texte = plier(ligne.textContent);
                    const garde = !q || texte.includes(q);
                    ligne.classList.toggle('sr-filtre', !garde);
                    if (garde) visiblesIci++;
                }
                // Le titre de la carte compte aussi : chercher « compte » doit
                // ramener la carte Compte entière, même si aucune de ses
                // lignes ne porte le mot.
                const titre = plier(carte.querySelector('h2')?.textContent);
                const parLeTitre = q && titre.includes(q);
                if (parLeTitre) {
                    lignes.forEach(l => { if (!l.hidden) l.classList.remove('sr-filtre'); });
                    visiblesIci = lignes.filter(l => !l.hidden).length;
                }
                carte.classList.toggle('sr-filtre', !!q && visiblesIci === 0);
                // Ce que la recherche trouve dans un pli se voit.
                const pli = q && carte.querySelector('details:has(.set-row:not(.sr-filtre))');
                if (pli) pli.open = true;
                trouves += visiblesIci;
            }

            if (vide) {
                vide.hidden = !q || trouves > 0;
                // Annoncé par `role="status"` : un filtrage silencieux ne dit
                // rien à qui ne voit pas la liste rétrécir.
                if (!vide.hidden) vide.textContent = `Aucun réglage ne correspond à « ${champ.value.trim()} ».`;
            }
        };

        champ.addEventListener('input', filtrer);
        champ.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && champ.value) { e.preventDefault(); champ.value = ''; filtrer(); }
        });
        croix?.addEventListener('click', () => { champ.value = ''; filtrer(); champ.focus(); });
    }

    // ── Emporter son apparence ────────────────────
    //
    // Regler theme, accent, densite et typographie prend du temps, et ce
    // temps etait perdu a chaque nouvel appareil. Un fichier le porte.
    //
    // Ce qui ENTRE est valide champ par champ par `Theme.importerApparence`
    // contre une liste fermee : un fichier d'apparence ne peut rien faire
    // que cette page ne permette deja. Et ce qui est refuse est DIT, sinon
    // on cherche pourquoi la couleur n'a pas change.
    function brancherApparence() {
        const bX = document.getElementById('btnApparenceExport');
        const bI = document.getElementById('btnApparenceImport');
        const champ = document.getElementById('apparenceFichier');
        if (!bX || !bI || !champ || !window.Theme) return;

        bX.addEventListener('click', () => {
            const data = window.Theme.exporterApparence();
            const n = Object.keys(data.reglages).length;
            if (!n) { MH.toast?.("Aucun réglage d’apparence à exporter"); return; }
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `inko-apparence-${new Date().toISOString().slice(0, 10)}.json`;
            document.body.appendChild(a); a.click(); a.remove();
            URL.revokeObjectURL(url);
            MH.toast?.(`Apparence exportée — ${n} réglage(s)`);
        });

        bI.addEventListener('click', () => champ.click());
        champ.addEventListener('change', async () => {
            const f = champ.files && champ.files[0];
            champ.value = '';                 // re-choisir le meme fichier doit remarcher
            if (!f) return;
            let donnees;
            try { donnees = JSON.parse(await f.text()); }
            catch (e) { MH.toast?.("Ce fichier n’est pas un fichier de réglages d’Inko"); return; }
            const r = window.Theme.importerApparence(donnees);
            if (r.erreur) { MH.toast?.(r.erreur); return; }
            if (!r.appliques.length) { MH.toast?.('Aucun réglage reconnu dans ce fichier'); return; }
            // Les segments affichent l'ancien choix tant qu'on ne les
            // resynchronise pas : la page mentirait sur son propre etat.
            initSegments();
            initAccent();
            MH.toast?.(r.refuses.length
                ? `${r.appliques.length} réglage(s) appliqué(s), ${r.refuses.length} refusé(s) : ${r.refuses.join(', ')}`
                : `Apparence importée — ${r.appliques.length} réglage(s)`);
        });
    }

    // ── PAGE-16 : tous les réglages, dans un fichier ──
    function brancherReglagesFichier() {
        const champ = document.getElementById('reglagesFichier');
        if (!champ || !window.MHExports) return;
        document.getElementById('btnReglagesExport').addEventListener('click', () => { window.MHExports.exporterReglages(); MH.toast?.('Réglages enregistrés'); });
        document.getElementById('btnReglagesImport').addEventListener('click', () => champ.click());
        champ.addEventListener('change', async () => {
            const f = champ.files && champ.files[0];
            champ.value = '';
            if (!f) return;
            let d;
            try { d = JSON.parse(await f.text()); } catch (e) { MH.toast?.('Ce fichier n’est pas un fichier de réglages d’Inko'); return; }
            const r = window.MHExports.appliquerReglages(d), cles = Object.keys(r.appliques);
            if (r.erreur) { MH.toast?.(r.erreur); return; }
            if (!cles.length) { MH.toast?.('Aucun réglage reconnu dans ce fichier'); return; }
            cles.forEach(k => TOUCHEES.add(k));
            initSegments();
            initAccent();
            // Le serveur garde sa copie, qui l'emporterait à la prochaine visite.
            if (API.isLoggedIn()) { try { await API.me.saveSettings(r.appliques); } catch (e) { MH.toastErreur(e); return; } }
            MH.toast?.(r.refuses.length ? `${cles.length} réglage(s) appliqué(s), ${r.refuses.length} refusé(s)` : `Réglages importés — ${cles.length}`);
        });
    }

    // ── HUB-10 : réinitialiser un réglage, une section, tout ──
    //
    // Chaque réglage modifié porte un petit « ↺ » qui le rend à sa valeur
    // d'origine. Une section ou l'ensemble se réinitialisent depuis une
    // feuille qui liste d'abord ce qui va changer : on ne revient pas en
    // arrière sur dix réglages sans les avoir vus.
    const ACCENT_DEFAUT = '#c1531b';
    const CARTES_RAZ = {
        lecture: ['readingDir', 'readMode', 'quality', 'readingLang'],
        apparence: ['theme', 'densite', 'echelle', 'accent', 'animations', 'daltonisme', 'encre', 'encre_flash'],
    };
    const defautDe = (cle) => {
        const s = SEGMENTS.find(x => x.key === cle);
        if (s) return s.def;
        if (cle === 'accent') return ACCENT_DEFAUT;
        return window.Storage.prefsDefaut?.()[cle];
    };
    /** Libellés lisibles d'un réglage et d'une valeur, tirés de la page. */
    function libelleRaz(cle, valeur) {
        const s = SEGMENTS.find(x => x.key === cle);
        const seg = s && document.getElementById(s.id);
        const ligne = seg?.closest('.set-row')?.querySelector('.set-row-label')?.textContent?.trim();
        const bouton = seg && [...seg.querySelectorAll('button')].find(b => b.dataset.val === String(valeur));
        if (seg?.type === 'checkbox' && valeur !== undefined) return { nom: ligne || cle, val: valeur === 'oui' ? 'Oui' : 'Non' };
        if (cle === 'accent') return { nom: 'Couleur d’accent', val: valeur === undefined ? 'retirée' : String(valeur) };
        return { nom: ligne || cle, val: valeur === undefined ? 'valeur d’origine' : (bouton?.textContent?.trim() || String(valeur)) };
    }
    /**
     * Ce qui change si l'on rend `cles` à leur défaut. Une clé sans défaut
     * connu est retirée (le code qui la lit reprend alors son propre défaut).
     * @returns {{ cle: string, avant: any, apres: any }[]}
     */
    function ecartsRaz(prefs, cles, defaut) {
        const out = [];
        for (const cle of cles) {
            if (!(cle in prefs) || prefs[cle] === null || prefs[cle] === undefined) continue;
            const d = defaut(cle);
            if (d !== undefined && String(prefs[cle]) === String(d)) continue;
            out.push({ cle, avant: prefs[cle], apres: d });
        }
        return out;
    }
    async function appliquerRaz(ecarts) {
        for (const { cle } of ecarts) { window.Storage.removePref(cle); TOUCHEES.add(cle); }
        const prefs = window.Storage.getPrefs();
        const cles = ecarts.map(e => e.cle);
        if (cles.includes('theme')) window.Theme.apply(prefs.theme || defautDe('theme'));
        if (cles.includes('densite')) window.Theme.applyDensite(defautDe('densite'));
        if (cles.includes('echelle')) window.Theme.applyEchelle(defautDe('echelle'));
        if (cles.includes('accent')) window.Theme.applyAccent(ACCENT_DEFAUT);
        if (cles.includes('animations')) window.Theme.applyMouvement();
        if (cles.includes('daltonisme')) window.Theme.applyDaltonisme();
        if (cles.includes('encre')) window.Theme.applyEncre();
        initSegments();
        initAccent();
        // `null` retire la clé côté hub (fusion JSON) : sans ça, sa copie
        // reviendrait à la prochaine visite.
        if (API.isLoggedIn() && cles.length) {
            try { await API.me.saveSettings(Object.fromEntries(cles.map(k => [k, null]))); }
            catch (e) { MH.toastErreur(e); }
        }
    }
    function peindreRaz() {
        const prefs = window.Storage.rawPrefs();
        for (const { id, key, def } of SEGMENTS) {
            const seg = document.getElementById(id);
            if (!seg) continue;
            let b = seg.parentElement.querySelector(`.set-raz[data-raz="${key}"]`);
            const modifie = ecartsRaz(prefs, [key], defautDe).length > 0;
            if (!modifie) { b?.remove(); continue; }
            if (b) continue;
            b = document.createElement('button');
            b.type = 'button';
            b.className = 'set-raz';
            b.dataset.raz = key;
            b.textContent = '↺';
            const l = libelleRaz(key, def);
            b.title = `Revenir à : ${l.val}`;
            b.setAttribute('aria-label', `${l.nom} : revenir à ${l.val}`);
            b.addEventListener('click', async () => {
                await appliquerRaz(ecartsRaz(window.Storage.rawPrefs(), [key], defautDe));
                toast(`${l.nom} : ${l.val}`, 1400);
            });
            seg.after(b);
        }
        document.querySelectorAll('[data-raz-carte]').forEach((b) => {
            b.disabled = !ecartsRaz(prefs, CARTES_RAZ[b.dataset.razCarte] || [], defautDe).length;
        });
    }
    function feuilleRaz(titre, ecarts, apres) {
        if (!ecarts.length) { toast('Rien à réinitialiser : tout est déjà réglé d’origine'); return; }
        const corps = document.createElement('div');
        corps.innerHTML = MH.html`<p class="set-raz-intro">${ecarts.length} réglage${ecarts.length > 1 ? 's' : ''} reviendr${ecarts.length > 1 ? 'ont' : 'a'} à leur valeur d’origine :</p>
            <ul class="set-raz-liste">${MH.brut(ecarts.map(({ cle, avant, apres: ap }) => {
                const a = libelleRaz(cle, avant), b = libelleRaz(cle, ap);
                return MH.html`<li><b>${a.nom}</b> <span>${a.val}</span> → <span>${b.val}</span></li>`;
            }).join(''))}</ul>`;
        MH.feuille({ titre, hauteur: 'rapide', contenu: corps, actions: [{ libelle: 'Réinitialiser', principal: true, onClick: async (f) => {
            await appliquerRaz(ecarts);
            f.fermer();
            toast(`${ecarts.length} réglage${ecarts.length > 1 ? 's' : ''} réinitialisé${ecarts.length > 1 ? 's' : ''}`);
            apres?.();
        } }] });
    }
    function brancherRaz() {
        document.querySelectorAll('[data-raz-carte]').forEach((b) => b.addEventListener('click', () => {
            const cles = CARTES_RAZ[b.dataset.razCarte] || [];
            feuilleRaz(b.textContent.trim(), ecartsRaz(window.Storage.rawPrefs(), cles, defautDe));
        }));
        document.getElementById('btnReglagesRaz')?.addEventListener('click', () => {
            // Tout ce que l'export de réglages emporte, et rien d'autre : ni
            // compte, ni session, ni mode invité.
            const cles = Object.keys(window.MHExports?.reglages?.().reglages || {});
            feuilleRaz('Tout réinitialiser', ecartsRaz(window.Storage.rawPrefs(), cles, defautDe),
                () => setTimeout(() => location.reload(), 700));
        });
    }
    MH._raz = { ecartsRaz };

    // ── COULEUR D'ACCENT ──
    function initAccent() {
        const el = document.getElementById('accentSwatches');
        if (!el || !window.Theme) return;
        // Une couleur porte un NOM, pas son code.
        //
        // Le title valait « #3b82f6 » : un lecteur d'écran annonçait
        // « dièse trois b huit deux f six », et la pastille n'était qu'un
        // rond de couleur — donc muette pour qui ne voit pas la couleur.
        // Relevé par l'audit des contrôles, qui signale les noms
        // accessibles illisibles.
        //
        // aria-pressed dit EN PLUS laquelle est choisie : la bordure ne le
        // dit qu'à l'œil.
        const presets = [
            [ACCENT_DEFAUT, 'd’origine'], ['#ff6b1a', 'Orange'], ['#3b82f6', 'Bleu'], ['#a855f7', 'Violet'],
            ['#22c55e', 'Vert'], ['#ec4899', 'Rose'], ['#ef4444', 'Rouge'],
            ['#06b6d4', 'Cyan'], ['#f59e0b', 'Ambre'],
        ];
        const cur = window.Theme.currentAccent();
        el.innerHTML = presets.map(([c, nom]) =>
            `<button class="accent-dot" data-accent="${c}" title="${nom}" aria-label="Couleur d’accentuation ${nom}" aria-pressed="${c.toLowerCase() === cur.toLowerCase()}" style="--teinte:${c}"></button>`
        ).join('') +
        `<label class="accent-libre" title="Couleur personnalisée"><svg aria-hidden="true" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><circle cx="8.5" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="7.5" r="1" fill="currentColor" stroke="none"/><circle cx="15.5" cy="10" r="1" fill="currentColor" stroke="none"/></svg>
            <!-- Audit QUAL-05 : le <label> qui l'entoure ne contient qu'une
                 icône SVG, donc aucun texte à annoncer — pour un lecteur
                 d'écran le champ n'a pas de nom. aria-label le donne. -->
            <input type="color" id="accentCustom" value="${cur}" aria-label="Couleur d’accentuation personnalisée">
        </label>`;
        const choose = (hex) => {
            window.Theme.setAccent(hex);
            savePref('accent', hex);
            initAccent(); // re-render pour la bordure active
        };
        el.querySelectorAll('.accent-dot').forEach(b => b.addEventListener('click', () => choose(b.dataset.accent)));
        el.querySelector('#accentCustom')?.addEventListener('input', (e) => choose(e.target.value));
    }

    // ── Sauvegarde d'une pref (locale + serveur si connecté) ──
    //
    // Les clés touchées ici sont celles d'un GESTE, et le geste prime sur
    // toute réponse arrivant après lui. Voir le chargement des réglages
    // serveur, plus haut.
    const TOUCHEES = new Set();

    async function savePref(key, val) {
        TOUCHEES.add(key);
        window.Storage.setPref(key, val);
        await (window.API?.ready || Promise.resolve());
        if (API.isLoggedIn()) {
            try { await API.me.saveSettings({ [key]: val }); } catch (e) { window.MH?.err?.('parametres.js', e); }
        }
    }

    // ── COMPTE ──
    /** Sans compte, rien à protéger ni à déconnecter. */
    function retirerCartesDeCompte() {
        for (const id of ['cardClesAcces', 'cardDoubleAuth', 'sessionsCard']) document.getElementById(id).hidden = true;
    }

    function renderAccount() {
        const body = document.getElementById('accountBody');
        const dangerCard = document.getElementById('dangerCard');
        const user = API.user;

        if (!user) {
            // Audit N1 : message honnête (non connecté ≠ serveur en panne)
            body.innerHTML = MH.guestNotice();
            retirerCartesDeCompte();
            return;
        }

        // Mode local : plus de mot de passe ni de connexion — juste l'identité
        // du profil (nom affiché sur le profil public et les commentaires).
        if (dangerCard) dangerCard.hidden = true;
        body.innerHTML = `
            <div class="set-row">
                <!-- Audit QUAL-05 : relié à son champ, sinon un lecteur d'écran
                     ne sait pas ce qu'on remplit. -->
                <label class="set-row-label" for="inpUsername">Nom d'utilisateur</label>
                <div class="set-nom">
                    <input class="set-input" id="inpUsername" value="${MH.esc(user.username)}">
                    <button class="btn btn-secondary btn-sm" id="btnSaveUsername">Enregistrer</button>
                </div>
            </div>`;

        document.getElementById('btnSaveUsername').addEventListener('click', async () => {
            const username = document.getElementById('inpUsername').value.trim();
            if (!username || username.length < 2) { toast('Nom trop court'); return; }
            try {
                await API.auth.updateProfile({ username });
                toast('Profil mis à jour');
                window.dispatchEvent(new CustomEvent('auth:change', { detail: { user: API.user } }));
            } catch (e) { MH.toastErreur(e); }
        });

        renderMotDePasse(body);
        // CPT-12 : seulement avec un hub (en mode sans hub, il n'y a pas de connexion à protéger).
        if (window.INKO_AUTONOME) for (const id of ['cardClesAcces', 'cardDoubleAuth']) document.getElementById(id).hidden = true;
        else {
            window.MHRubriques.quand('compte', () => {
                window.MHClesAcces?.peindre(document.getElementById('clesAccesZone'));   // CPT-13
                window.MHOidc?.peindre(document.getElementById('oidcZone'));   // CPT-17
                window.MHDoubleAuth?.peindre(document.getElementById('doubleAuthZone'));
            });
            window.MHRubriques.quand('hub', () => window.MHOidc?.monterHub());
        }
        renderSessions();
        renderBackups();
        renderFileSync();
        renderRaccourcis();
        renderGestes();
        renderDesktop();
        renderInstance();
        document.addEventListener('inko:instance', () => renderInstance());
        window.MHRubriques.quand('donnees', () => {
            window.MH.sauvegardeDistante?.monter();
            window.MH.emplacements?.monter();
            window.MH.dossiersSurveilles?.monter();   // FMT-02
        });
        window.MHRubriques.quand('hub', () => {
            window.MH.moderation?.monter();
            window.MH.reseauHub?.monter();
            window.MH.journalServeur?.monter();
        });
    }

    // ── MOT DE PASSE (FON-05) ───────────────────────────────
    // Le serveur savait le changer, aucun écran ne le demandait : il fallait
    // passer par « mot de passe oublié ». Absent en mode local.
    async function renderMotDePasse(body) {
        const p = await API.auth.providers().catch(() => null);
        if (!p || !p.motDePasse) return;
        // Une ligne, comme le reste : trois champs ouverts en permanence pour un
        // geste d'une fois par an prenaient la moitié de la carte.
        const ligne = document.createElement('div');
        ligne.className = 'set-row';
        ligne.innerHTML = `<div><div class="set-row-label">Mot de passe</div>
            <div class="set-row-desc">Le changer déconnecte tes autres appareils.</div></div>
            <button type="button" class="btn btn-secondary btn-sm" aria-expanded="false" aria-controls="formMotDePasse">Changer le mot de passe</button>`;
        const form = document.createElement('form');
        form.id = 'formMotDePasse';
        form.hidden = true;
        form.innerHTML = `
            <div class="set-field">
                <label for="mdpActuel">Mot de passe actuel</label>
                <input class="set-input" id="mdpActuel" name="currentPassword" type="password" autocomplete="current-password" required>
            </div>
            <div class="set-field">
                <label for="mdpNouveau">Nouveau mot de passe</label>
                <input class="set-input" id="mdpNouveau" name="newPassword" type="password" autocomplete="new-password" required>
            </div>
            <div class="set-mdp-bas">
                <button class="btn btn-primary btn-sm" type="submit">Enregistrer</button>
                <p class="set-row-desc" id="mdpMessage" role="status"></p>
            </div>`;
        const ouvre = ligne.querySelector('button');
        ouvre.addEventListener('click', () => {
            form.hidden = !form.hidden;
            ouvre.setAttribute('aria-expanded', String(!form.hidden));
            if (!form.hidden) document.getElementById('mdpActuel').focus();
        });
        body.appendChild(ligne);
        body.appendChild(form);
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const bouton = form.querySelector('button');
            const message = document.getElementById('mdpMessage');
            bouton.disabled = true;
            try {
                await API.auth.changePassword({ currentPassword: form.currentPassword.value, newPassword: form.newPassword.value });
                form.reset();
                message.textContent = 'Mot de passe changé. Tes autres appareils sont déconnectés.';
                renderSessions();
            } catch (err) {
                message.textContent = err.network ? 'Le serveur ne répond pas.' : (err.message || 'Le changement a échoué.');
            } finally { bouton.disabled = false; }
        });
    }

    // ── SANTE DE L'INSTANCE (audit AMEL-116) ────────────────
    async function renderInstance() {
        const carte = document.getElementById('instanceCard');
        const liste = document.getElementById('instanceList');
        const sous  = document.getElementById('instanceSub');
        if (!carte || !liste) return;
        let d;
        try { d = await API.instance(); } catch (e) { return; }
        // ROB-03 : une réponse vide (proxy, serveur ancien) levait une exception
        // et affichait « Node undefined ». Carte masquée plutôt que fausse.
        if (!d || !d.base || !d.sauvegardes || !d.extensions) return;
        carte.hidden = false;

        const mo = (o) => (o == null ? '—' : (o / 1073741824 >= 1
            ? (o / 1073741824).toFixed(1) + ' Go' : Math.round(o / 1048576) + ' Mo'));
        const duree = (s) => {
            if (s < 3600) return Math.round(s / 60) + ' min';
            if (s < 86400) return Math.round(s / 3600) + ' h';
            return Math.round(s / 86400) + ' j';
        };
        if (sous) {
            sous.textContent = [`Version ${d.version || 'dev'}`,
                d.node && `Node ${d.node}`,
                Number.isFinite(d.uptimeSec) && `en ligne depuis ${duree(d.uptimeSec)}`,
                Number.isFinite(d.memoireMo) && `${d.memoireMo} Mo de mémoire`].filter(Boolean).join(' · ');
        }

        // La sauvegarde est le seul poste ou l'AGE compte plus que l'etat :
        // « 12 fichiers » ne dit pas si le mecanisme tourne encore.
        const age = d.sauvegardes.derniere?.ageJours;
        const sauvEtat = !d.sauvegardes.derniere ? 'err'
            : age > 3 ? 'warn' : 'ok';
        const lignes = [
            [d.base.ok ? 'ok' : 'err', 'Base de données',
                d.base.ok ? `répond en ${d.base.latenceMs} ms` : (d.base.error || 'injoignable')],
            [d.volumes ? 'ok' : 'warn', 'Contenu',
                d.volumes ? `${MH.nombre(d.volumes.comptes)} compte(s) · ${MH.nombre(d.volumes.favoris)} favoris · ${MH.nombre(d.volumes.chapitresLus)} chapitres lus`
                    : 'non mesurable'],
            [d.extensions.total ? 'ok' : 'err', 'Extensions',
                d.extensions.total ? `${d.extensions.total} source(s) chargée(s)` : 'aucune — catalogue vide'],
            [sauvEtat, 'Sauvegardes',
                d.sauvegardes.derniere
                    ? `${d.sauvegardes.total} fichier(s) · dernière il y a ${age} j`
                        + (d.sauvegardes.chiffrees ? ' · chiffrées' : ' · EN CLAIR')
                    : 'aucune sauvegarde trouvée'],
            // OPS-03 : la copie hors machine (BACKUP_COPIE_DIR), quand elle est configurée.
            ...(d.sauvegardes.copie ? [[!d.sauvegardes.copie.le ? 'warn' : d.sauvegardes.copie.ok ? 'ok' : 'err', 'Copie hors machine',
                !d.sauvegardes.copie.le ? 'pas encore faite depuis le démarrage'
                    : d.sauvegardes.copie.ok ? `chiffrée, dernière copie ${MH.date(d.sauvegardes.copie.le)}`
                        : `en échec : ${d.sauvegardes.copie.erreur}`]] : []),
            // DSK-06 : tables abîmées détectées au démarrage (app installée).
            ...(d.integrite && d.integrite.verifieLe ? [[d.integrite.abimees.length ? 'err' : 'ok', 'Intégrité de la base',
                d.integrite.abimees.length
                    ? `tables abîmées : ${d.integrite.abimees.map(a => a.table).join(', ')} — restaure une sauvegarde ci-dessous`
                    : 'tables vérifiées au démarrage']] : []),
            // COV-03 : la passe de fond qui répare les couvertures absentes ou mortes.
            ...(d.couvertures ? [[d.couvertures.introuvables && !d.couvertures.reparees ? 'warn' : 'ok', 'Couvertures',
                d.couvertures.examinees
                    ? `${MH.nombre(d.couvertures.reparees)} réparée(s), ${MH.nombre(d.couvertures.introuvables)} introuvable(s) à la dernière passe`
                    : 'aucune couverture manquante ni morte connue']] : []),
            ...(d.disque ? [[d.disque.libre / d.disque.total < 0.1 ? 'warn' : 'ok', 'Disque',
                `${mo(d.disque.libre)} libres sur ${mo(d.disque.total)}`]] : []),
        ];
        const signe = { ok: 'check', warn: 'alerte', err: 'fermer' };
        liste.innerHTML = lignes.map(([e, quoi, detail]) => `
            <div class="set-row">
                <div>
                    <div class="set-row-label"><span class="etat-${e}">${MH.icon(signe[e], 16)}</span> ${MH.esc(quoi)}</div>
                    <div class="set-row-desc">${MH.esc(detail)}</div>
                </div>
            </div>`).join('');
    }

    // ── APP DE BUREAU (audit AMEL-93) ───────────────────────
    // Le plugin d'autostart est CHARGE mais l'option reste desactivee par
    // defaut : decider tout seul qu'un logiciel se lance a l'ouverture de
    // session n'est pas une amelioration, c'est une intrusion. C'est donc un
    // reglage, visible et reversible.
    // UXD-25 : toujours lire dans une seconde fenêtre. Le choix est gardé par
    // l'application, qui trie elle-même les pages : absent d'une ancienne
    // version, la ligne ne s'affiche pas.
    async function lectureAPart(invoke) {
        const rang = document.getElementById('rowLecteurAPart');
        const tgl = document.getElementById('tglLecteurAPart');
        if (!rang || !tgl) return;
        try { tgl.classList.toggle('on', !!(await invoke('lecteur_a_part'))); } catch (e) { return; }
        rang.hidden = false;
        tgl.addEventListener('click', async () => {
            const veut = !tgl.classList.contains('on');
            tgl.classList.toggle('on', veut);
            try { tgl.classList.toggle('on', !!(await invoke('definir_lecteur_a_part', { actif: veut }))); }
            catch (e) { tgl.classList.toggle('on', !veut); toast('Réglage non enregistré : ' + e); }
        });
    }

    async function renderDesktop() {
        const carte = document.getElementById('desktopCard');
        const tgl = document.getElementById('tglAutostart');
        const invoke = window.__TAURI__?.core?.invoke;
        if (!carte || !tgl || !invoke) return;   // hors app Tauri : rien a proposer
        carte.hidden = false;
        lectureAPart(invoke);
        let actif = false;
        try { actif = await invoke('autostart_actif'); } catch (e) { tgl.closest('.set-row').hidden = true; return; }   // PLT-09 : version portable
        tgl.classList.toggle('on', !!actif);
        tgl.addEventListener('click', async () => {
            const veut = !tgl.classList.contains('on');
            tgl.classList.toggle('on', veut);
            try {
                // On relit l'etat REEL renvoye par le systeme plutot que de
                // supposer que l'appel a marche : une politique d'entreprise ou
                // un antivirus peuvent refuser l'entree de registre.
                const obtenu = await invoke('definir_autostart', { actif: veut });
                tgl.classList.toggle('on', !!obtenu);
                toast(obtenu ? 'Inko démarrera avec Windows' : 'Démarrage automatique désactivé');
            } catch (e) {
                tgl.classList.toggle('on', !veut);
                toast('Impossible de modifier le démarrage automatique : ' + e);
            }
        });
    }

    // ── GESTES SUR LES CARTES ───────────────────────────────
    // Même forme que les raccourcis : une liste déclarative, et une
    // préférence qui ne stocke QUE les écarts au défaut. La différence
    // est le contrôle — on ne capture pas un balayage comme on capture
    // une touche, donc c'est une liste de choix et non un enregistreur.
    function renderGestes() {
        const liste = document.getElementById('gesturesList');
        const G = window.MH?.gestesCartes;
        if (!liste || !G) {
            // Le module ne vit que là où des cartes existent : sur une page
            // sans carte, la section n'a rien à régler et ne s'affiche pas.
            document.getElementById('gesturesCard')?.setAttribute('hidden', '');
            return;
        }
        liste.innerHTML = G.gestes.map(g => {
            const cur = G.choix(g.id);
            const opts = G.actions.map(a =>
                `<option value="${MH.esc(a.id)}"${a.id === cur ? ' selected' : ''}>${MH.esc(a.libelle)}</option>`).join('');
            return `<div class="set-row">
                <div>
                    <div class="set-row-label">${MH.esc(g.label)}</div>
                    <div class="set-row-desc">Par défaut : ${MH.esc(
        G.actions.find(a => a.id === g.defaut)?.libelle || g.defaut)}</div>
                </div>
                <select class="champ champ--compact" data-geste="${MH.esc(g.id)}"
                        aria-label="Action du ${MH.esc(g.label.toLowerCase())}">${opts}</select>
            </div>`;
        }).join('');

        liste.querySelectorAll('[data-geste]').forEach(sel => {
            sel.addEventListener('change', async () => {
                let perso = {};
                try { perso = JSON.parse(window.Storage.getPref(G.cle) || '{}'); } catch (e) { perso = {}; }
                const g = G.gestes.find(x => x.id === sel.dataset.geste);
                // On n'enregistre que l'ÉCART au défaut : une préférence qui
                // recopie les défauts les fige, et le jour où un défaut
                // change, elle garde l'ancien sans que personne l'ait voulu.
                if (g && sel.value === g.defaut) delete perso[sel.dataset.geste];
                else perso[sel.dataset.geste] = sel.value;
                await savePref(G.cle, JSON.stringify(perso));
                renderGestes();
                toast('Enregistré', 1200);
            });
        });
    }

    // ── RACCOURCIS CLAVIER (audit AMEL-82) ──────────────────
    function renderRaccourcis() {
        const liste = document.getElementById('shortcutsList');
        if (!liste || !MH.raccourcis) return;
        const pli = /** @type {HTMLDetailsElement} */ (document.getElementById('shortcutsPli'));
        if (window.matchMedia('(min-width: 1100px)').matches || location.hash === '#shortcutsCard') pli.open = true;
        const T = window.MHTouches, lecteur = T.liste();
        const seul = (o) => lecteur.filter(r => r.ou.length === 1 && r.ou[0] === o);
        // Une seule carte pour toutes les touches (UXD-24), rangée par endroit.
        const groupes = [
            ['Partout', MH.raccourcis(), 'page'],
            ['Dans les deux lecteurs', lecteur.filter(r => r.ou.length === 2), 'lecteur'],
            ['Lecteur de mangas', seul('images'), 'lecteur'],
            ['Lecteur de romans', seul('romans'), 'lecteur'],
        ];
        const ligne = (r, portee) => `
            <div class="set-row">
                <div>
                    <div class="set-row-label">${MH.esc(r.label)}</div>
                    ${r.touche ? '' : '<div class="set-row-desc">Désactivé</div>'}
                </div>
                <button class="raccourci-touche" data-sc="${MH.esc(r.id)}" data-portee="${portee}"
                    aria-label="Modifier le raccourci ${MH.esc(r.label)}">${r.touche ? MH.esc(r.touche) : '—'}</button>
            </div>`;
        liste.innerHTML = groupes.map(([titre, l, portee]) => `<section class="raccourcis-groupe"><h3>${titre}</h3>${l.map(r => ligne(r, portee)).join('')}</section>`).join('');

        liste.querySelectorAll('[data-sc]').forEach(b => {
            b.addEventListener('click', () => {
                const prec = b.textContent;
                b.textContent = '…';
                b.disabled = false;
                // On capture la touche PHYSIQUEMENT plutot que de la faire
                // saisir : demander « tape la lettre » dans un champ texte
                // laisserait passer « Ctrl » ou une chaine de trois caracteres.
                const onKey = (e) => {
                    e.preventDefault(); e.stopPropagation();
                    document.removeEventListener('keydown', onKey, true);
                    if (e.key === 'Escape') { b.textContent = prec; return; }
                    // Retour arriere = desactiver, pas « touche Backspace ».
                    const touche = (e.key === 'Backspace' || e.key === 'Delete') ? '' : e.key;
                    if (touche && touche.length > 1) {   // F1, Tab, Enter…
                        toast('Choisis un caractère simple');
                        b.textContent = prec; return;
                    }
                    let echange = null;
                    if (b.dataset.portee === 'lecteur') echange = T.choisir(b.dataset.sc, touche).echange;
                    else {
                        echange = touche ? MH.raccourcis().find(r => r.id !== b.dataset.sc && r.touche === touche)?.label : null;
                        const avant = MH.raccourcis().find(r => r.id === b.dataset.sc)?.touche;
                        const autre = echange && MH.raccourcis().find(r => r.label === echange).id;
                        MH.setRaccourci(b.dataset.sc, touche);
                        if (autre && avant) MH.setRaccourci(autre, avant);
                    }
                    toast(echange ? `Touche échangée avec « ${echange} »` : touche ? `Raccourci : ${touche}` : 'Raccourci désactivé');
                    const { sc, portee } = b.dataset;
                    renderRaccourcis();
                    liste.querySelector(`[data-sc="${sc}"][data-portee="${portee}"]`)?.focus();
                };
                document.addEventListener('keydown', onKey, true);
            });
        });

        const reset = document.getElementById('btnResetShortcuts');
        if (reset && !reset.dataset.lie) {
            reset.dataset.lie = '1';
            reset.addEventListener('click', () => {
                MH.resetRaccourcis(); window.MHTouches.reinitialiser();
                toast('Raccourcis réinitialisés');
                renderRaccourcis();
            });
        }
    }

    // ── FILE HORS-LIGNE (audit AMEL-79) ─────────────────────
    function renderFileSync() {
        const carte = document.getElementById('syncCard');
        const liste = document.getElementById('syncList');
        const sous  = document.getElementById('syncSub');
        if (!carte || !liste || !API.offlineQueue) return;
        const q = API.offlineQueue();
        // Rien en attente = rien a dire. Une carte « 0 action » ferait croire
        // a un probleme la ou tout va bien.
        if (!q.length) { carte.hidden = true; return; }
        carte.hidden = false;
        if (sous) {
            sous.textContent = navigator.onLine
                ? `${q.length} action(s) en attente d'envoi.`
                : `${q.length} action(s) gardées hors-ligne : elles partiront au retour du réseau.`;
        }
        liste.innerHTML = q.slice(0, 20).map(e => `
            <div class="set-row">
                <div>
                    <div class="set-row-label">${MH.esc(e.label)}</div>
                    <div class="set-row-desc">${MH.esc(ilYA(e.at))}</div>
                </div>
            </div>`).join('');

        const b = document.getElementById('btnFlushSync');
        if (b && !b.dataset.lie) {
            b.dataset.lie = '1';
            b.addEventListener('click', async () => {
                if (!navigator.onLine) { toast('Toujours hors-ligne'); return; }
                b.disabled = true;
                try { await API.flushOffline(); } finally { b.disabled = false; renderFileSync(); }
            });
        }
    }

    // ── SAUVEGARDES (audit AMEL-73) ─────────────────────────
    // Restauration en trois temps : voir ce qui existe, previsualiser CE QUI
    // VA ENTRER, puis confirmer. Un bouton « restaurer » sans apercu demande
    // de faire confiance a un nom de fichier.
    // FEA-03 : avant quoi un instantané a été pris. Après un retrait
    // malheureux, c'est « avant un retrait en lot » qu'on cherche.
    const AVANT_SAUVEGARDE = {
        retrait: 'avant un retrait en lot', restauration: 'avant une restauration',
        import: 'avant un import', maj: 'avant une mise à jour', migration: 'avant une migration de la base',
        retour: 'avant un retour en arrière',
    };
    // Ce que la restauration CHANGERAIT, pas seulement ce que le fichier contient.
    function phraseRetour(p) {
        const r = p.retour;
        if (!r) return null;   // serveur antérieur à FEA-03
        if (!r.favorites && !r.readChapters) return '';
        const morceaux = [];
        if (r.favorites) {
            const noms = (r.apercu || []).map(t => `« ${t} »`).join(', ');
            const reste = r.favorites - (r.apercu || []).length;
            morceaux.push(`${r.favorites} série(s) de retour${noms ? ' : ' + noms : ''}${reste > 0 ? ` et ${reste} autre(s)` : ''}`);
        }
        if (r.readChapters) morceaux.push(`${r.readChapters} chapitre(s) de nouveau marqué(s) lu(s)`);
        return morceaux.join(' ; ') + '.';
    }
    // SAU-08 : revenir à un jour précis enlève aussi : on nomme ce qui part.
    function phraseDepart(d) {
        const morceaux = [];
        if (d.favorites) {
            const reste = d.favorites - (d.apercu || []).length;
            morceaux.push(`${d.favorites} série(s) ajoutée(s) depuis, retirée(s) : ${(d.apercu || []).map(t => `« ${t} »`).join(', ')}${reste > 0 ? ` et ${reste} autre(s)` : ''}`);
        }
        if (d.modifiees) morceaux.push(`${d.modifiees} série(s) avec leur statut et leur catégorie d’alors`);
        return morceaux.length ? morceaux.join(' ; ') + '.' : '';
    }
    window.MH._phraseDepart = phraseDepart;
    window.MH._phraseRetour = phraseRetour;   // exposé pour les tests

    // SAU-05 : la carte reste visible pour qui peut sauvegarder, même sans aucune copie.
    function brancherSauvegarde(carte) {
        const b = document.getElementById('btnSauvegarder');
        if (!b || (API.user?.role !== 'admin' && !API.user?.local)) return;
        b.hidden = false; carte.hidden = false;
        b.onclick = async () => {
            b.disabled = true;
            try { await API.me.backupCreer(); MH.toast?.('Sauvegarde faite'); await renderBackups(); } catch (e) { MH.toastErreur(e); }
            b.disabled = false;
        };
    }

    window.MH._renderBackups = () => renderBackups();
    // SAU-11 : ce que dit la dernière restauration à blanc de chaque fichier.
    function etatVerification(v) {
        if (!v) return ' · <span class="bk-verif">pas encore vérifiée</span>';
        return v.ok ? ` · <span class="bk-verif ok">vérifiée ${MH.esc(MH.date ? MH.date(v.le) : String(v.le).slice(0, 10))}</span>`
            : ` · <span class="bk-verif ko">ne se restaure pas entièrement</span>`;
    }
    function detailVerification(r) {
        const p = (r.problemes || [])[0];
        if (!p) return 'vérification incomplète';
        if (p.erreur) return (p.compte ? p.compte + ' : ' : '') + p.erreur;
        const e = (p.ecarts || [])[0];
        return e ? `${p.compte} : table ${e.table}, ${e.relu} ligne(s) revenue(s) sur ${e.attendu}` : 'écart inconnu';
    }

    async function renderBackups() {
        const carte = document.getElementById('backupCard');
        const liste = document.getElementById('backupList');
        const sous  = document.getElementById('backupSub');
        if (!carte || !liste) return;
        let d;
        try { d = await API.me.backups(); } catch (e) { return; }
        if (!d || !Array.isArray(d.items)) return;
        brancherSauvegarde(carte);
        if (!d.items.length) return;   // ROB-03   // rien a montrer : une section vide n'informe pas
        carte.hidden = false;

        if (sous) {
            sous.textContent = d.surAppareil ? 'Une copie par jour, gardée sur cet appareil. Désinstaller Inko les efface : exporte ta bibliothèque pour la garder ailleurs.' : `${d.items.length} sauvegarde(s) · ${d.encrypted ? 'chiffrées (AES-256-GCM)' : 'en clair sur le disque'}`
                + ` · dossier ${d.directory}`;
        }
        if (d.surAppareil) carte.querySelector('p.sub').textContent = 'Les fichiers que tu as importés (EPUB, CBZ, PDF) ne sont pas dans ces copies.';
        liste.innerHTML = d.items.map(b => `
            <div class="set-row" data-bk="${MH.esc(b.file)}">
                <div>
                    <div class="set-row-label">${MH.esc(new Date(b.at).toLocaleString((typeof MH !== 'undefined' && MH.locale ? MH.locale() : 'fr-FR')))}${b.encrypted ? ' · chiffree' : ''}${AVANT_SAUVEGARDE[b.avant] ? ` <span class="bk-avant">${MH.esc(AVANT_SAUVEGARDE[b.avant])}</span>` : ''}</div>
                    <div class="set-row-desc">${d.surAppareil ? '' : MH.esc(b.file) + ' · '}${Math.max(1, Math.round(b.size / 1024))} Ko${d.surAppareil ? '' : etatVerification(b.verification)}</div>
                </div>
                <div class="bk-actions">
                    ${API.user?.role === 'admin' ? `<button class="btn btn-ghost btn-sm" data-bk-verif="${MH.esc(b.file)}">Vérifier</button>` : ''}
                    <button class="btn btn-ghost btn-sm" data-bk-revenir="${MH.esc(b.file)}" data-enc="${b.encrypted ? '1' : ''}">Revenir à ce jour</button>
                    <button class="btn btn-secondary btn-sm" data-bk-restore="${MH.esc(b.file)}" data-enc="${b.encrypted ? '1' : ''}">Restaurer</button>
                </div>
            </div>`).join('');

        // SAU-11 : relire et restaurer à blanc, à la demande (administrateur).
        liste.querySelectorAll('[data-bk-verif]').forEach(b => {
            b.addEventListener('click', async () => {
                b.disabled = true;
                const avant = b.textContent;
                b.textContent = 'Vérification…';
                try {
                    const r = await API.me.backupVerifier(b.dataset.bkVerif);
                    toast(r.ok ? `Sauvegarde relue et restaurée à blanc : ${r.comptes} compte(s), ${r.lignes} ligne(s), tout est revenu.`
                        : `Problème : ${detailVerification(r)}`, r.ok ? 4500 : 9000);
                    renderBackups();
                } catch (e) { MH.toastErreur(e); }
                finally { b.disabled = false; b.textContent = avant; }
            });
        });

        // SAU-08 : la bibliothèque redevient exactement celle de ce jour-là.
        liste.querySelectorAll('[data-bk-revenir]').forEach(b => {
            b.addEventListener('click', async () => {
                const file = b.dataset.bkRevenir;
                let phrase = null;
                if (b.dataset.enc) {
                    phrase = await MH.prompt('Cette sauvegarde est chiffrée.', {
                        title: 'Phrase secrète', placeholder: 'BACKUP_PASSPHRASE', okText: 'Continuer' });
                    if (phrase === null) return;
                }
                b.disabled = true;
                try {
                    const p = await API.me.backupPreview(file, phrase);
                    if (!p.depart) { toast('Cette sauvegarde est trop ancienne pour revenir en arrière. « Restaurer » reste possible.', 5000); return; }
                    const change = [phraseRetour(p), phraseDepart(p.depart)].filter(Boolean).join(' ');
                    const ok = await MH.confirm(`Revenir à ta bibliothèque du ${MH.date(p.createdAt || Date.now())} ?`, {
                        okText: 'Revenir à ce jour', danger: true,
                        message: `${change || 'Les séries sont les mêmes ; la progression, les notes et les signets reviendront à ce jour.'} `
                            + 'Séries, progression, chapitres lus, notes et signets seront ceux de ce jour. '
                            + 'Ta bibliothèque d’aujourd’hui est sauvegardée avant : tu pourras y revenir de la même façon.' });
                    if (!ok) return;
                    await API.me.backupRevenir(file, phrase);
                    toast('Ta bibliothèque est revenue à ce jour. Celle d’avant est dans la liste.', 6000);
                    renderBackups();
                } catch (e) { MH.toastErreur(e); }
                finally { b.disabled = false; }
            });
        });

        liste.querySelectorAll('[data-bk-restore]').forEach(b => {
            b.addEventListener('click', async () => {
                const file = b.dataset.bkRestore;
                let phrase = null;
                if (b.dataset.enc) {
                    phrase = await MH.prompt('Cette sauvegarde est chiffree.', {
                        title: 'Phrase secrète', placeholder: 'BACKUP_PASSPHRASE', okText: 'Continuer' });
                    if (phrase === null) return;
                }
                b.disabled = true;
                try {
                    const p = await API.me.backupPreview(file, phrase);
                    const retour = phraseRetour(p);
                    if (retour === '') {
                        toast('Rien ne reviendrait : tout ce que contient cette sauvegarde est déjà dans ta bibliothèque.', 5000);
                        return;
                    }
                    const ok = await MH.confirm(
                        `Restaurer ta sauvegarde du ${MH.date(p.createdAt || Date.now())} ?`,
                        { okText: 'Restaurer',
                            message: (retour ? retour + ' ' : '')
                                + (p.actuel ? `Tu as aujourd'hui ${p.actuel.favorites} série(s) suivie(s). ` : '')
                                + `Elle contient ${p.mine.favorites} favori(s), ${p.mine.readChapters} chapitre(s) lu(s), `
                                + `${p.mine.progress} progression(s), ${p.mine.ratings} note(s), ${p.mine.lists} liste(s). `
                                + "La restauration FUSIONNE : rien de ce que tu as aujourd'hui ne sera supprimé." });
                    if (!ok) return;
                    const r = await API.me.backupRestore(file, phrase);
                    const n = r.imported || {};
                    // DAT-14 : l'état d'avant a été photographié ; on le dit, c'est le filet.
                    toast(`Restauré : ${n.favorites || 0} favoris, ${n.readChapters || 0} chapitres lus`
                        + (r.sauvegarde ? ' · état précédent sauvegardé (voir la liste ci-dessus)' : ''), r.sauvegarde ? 6000 : 3500); if (r.sauvegarde) renderBackups();
                } catch (e) { MH.toastErreur(e); }
                finally { b.disabled = false; }
            });
        });
    }

    // ── SESSIONS ACTIVES (audit AMEL-69) ────────────────────
    // Avant : aucune visibilite ni controle. Le seul levier etait
    // `token_version`, qui deconnecte TOUT — y compris les appareils qu'on
    // voulait garder.
    async function renderSessions() {
        const carte = document.getElementById('sessionsCard');
        const liste = document.getElementById('sessionsList');
        if (!carte || !liste) return;
        let sessions;
        try { sessions = await API.auth.sessions(); }
        catch (e) { sessions = []; }
        // Mieux qu'une section vide et inerte. Sinon la carte est là dès
        // l'ouverture : l'ajouter après coup repoussait toute la rubrique.
        carte.hidden = !sessions.length;
        if (!sessions.length) return;
        brancherJournalConnexions();

        // Cette carte affichait TOUTES les sessions, sans plafond. Sur ce
        // compte elle en a 219 : 14 189 px de haut, soit 72 % d’une page
        // de paramètres qui en fait 19 810. Un réglage était noyé sous une
        // liste. On montre la session courante et les quatre plus
        // récentes ; le reste se déplie à la demande.
        const rangee = s => `
            <div class="set-row" data-sess="${MH.esc(s.id)}">
                <div>
                    <div class="set-row-label">${MH.esc(s.device)}${s.current ? ' <span class="sess-ici">· cet appareil</span>' : ''}</div>
                    <div class="set-row-desc">${MH.esc(s.ip || 'adresse inconnue')} · vue ${ilYA(s.lastSeenAt)} · ouverte ${ilYA(s.createdAt)}</div>
                </div>
                <button class="btn btn-secondary btn-sm" data-revoke="${MH.esc(s.id)}">${s.current ? 'Me déconnecter' : 'Fermer'}</button>
            </div>`;

        const rang = [...sessions].sort((a, b) =>
            (b.current ? 1 : 0) - (a.current ? 1 : 0)
            || new Date(b.lastSeenAt) - new Date(a.lastSeenAt));
        const VISIBLES = 5;
        const reste = rang.length - VISIBLES;
        liste.innerHTML = rang.slice(0, VISIBLES).map(rangee).join('')
            + (reste > 0
                ? `<div class="set-row sess-reste-ligne">
                       <button type="button" class="sess-plus" id="sessPlus"
                           aria-expanded="false">Voir les ${reste} autres sessions</button>
                   </div>
                   <div id="sessReste" hidden>${rang.slice(VISIBLES).map(rangee).join('')}</div>`
                : '');

        const plus = document.getElementById('sessPlus');
        plus?.addEventListener('click', () => {
            const zone = document.getElementById('sessReste');
            const ouvert = !zone.hidden;
            zone.hidden = ouvert;
            plus.setAttribute('aria-expanded', String(!ouvert));
            plus.textContent = ouvert
                ? `Voir les ${reste} autres sessions`
                : 'Masquer les autres sessions';
        });

        liste.querySelectorAll('[data-revoke]').forEach(b => {
            b.addEventListener('click', async () => {
                const id = b.dataset.revoke;
                const soi = sessions.find(x => x.id === id)?.current;
                if (soi && !await MH.confirm('Fermer cette session te déconnecte immédiatement.', {
                    danger: true, okText: 'Me déconnecter' })) return;
                try {
                    const r = await API.auth.revokeSession(id);
                    if (r.self) { toast('Déconnecté'); setTimeout(() => location.reload(), 600); return; }
                    toast('Session fermée');
                    renderSessions();
                } catch (e) { MH.toastErreur(e); }
            });
        });

        const autres = document.getElementById('btnRevokeOthers');
        if (autres && !autres.dataset.lie) {
            autres.dataset.lie = '1';
            autres.addEventListener('click', async () => {
                if (!await MH.confirm('Fermer toutes les autres sessions ?', {
                    danger: true, okText: 'Fermer les autres',
                    message: 'Cet appareil reste connecté. Tous les autres devront se reconnecter.' })) return;
                try {
                    const r = await API.auth.revokeOthers();
                    toast(r.closed ? `${r.closed} session(s) fermée(s)` : 'Aucune autre session');
                    renderSessions();
                } catch (e) { MH.toastErreur(e); }
            });
        }
    }

    // ── CPT-16 : journal des connexions ──
    const METHODES_CONNEXION = { 'mot-de-passe': 'mot de passe', inscription: 'inscription', google: 'Google', appairage: 'appairage', local: 'cet ordinateur', 'cle-acces': 'clé d’accès', oidc: 'fournisseur d’identité', 'code-2fa': 'code de double authentification' };
    /** Les échecs des 30 derniers jours, ce qu'on veut savoir d'un coup d'œil. */
    function echecsRecents(lignes, maintenant = Date.now()) {
        return lignes.filter(l => !l.reussie && maintenant - new Date(l.at).getTime() < 30 * 86400e3).length;
    }
    async function brancherJournalConnexions() {
        const b = document.getElementById('btnJournalConnexions');
        if (!b || b.dataset.lie) return;
        b.dataset.lie = '1';
        let lignes = [];
        try { lignes = await API.auth.connexions(); } catch (e) { b.closest('.set-row').hidden = true; return; }
        const n = echecsRecents(lignes);
        if (n) document.getElementById('journalConnexionsResume').textContent = `${n} tentative${n > 1 ? 's' : ''} sans succès ces 30 derniers jours. Les 100 dernières connexions sont gardées.`;
        b.addEventListener('click', async () => {
            try { await MH.charger('assets/js/feuille.js'); lignes = await API.auth.connexions(); } catch (e) { MH.toastErreur?.(e); return; }
            const corps = document.createElement('div');
            corps.innerHTML = lignes.length
                ? MH.html`<ul class="set-journal">${lignes.map(l => MH.html`<li class="${l.reussie ? '' : 'echec'}">
                    <b>${l.reussie ? 'Connexion' : 'Échec'}</b> par ${METHODES_CONNEXION[l.methode] || l.methode}
                    <span>${l.device} · ${l.ip || 'adresse inconnue'} · ${MH.fullDate ? MH.fullDate(l.at) : MH.date(l.at)}</span></li>`)}</ul>`
                : MH.html`<p class="set-raz-intro">Aucune connexion notée pour l’instant.</p>`;
            MH.feuille({ titre: 'Journal des connexions', hauteur: 'edition', contenu: corps });
        });
    }
    MH._connexions = { echecsRecents };

    function ilYA(ts) {
        const s = Math.floor((Date.now() - new Date(ts).getTime()) / 1000);
        if (s < 60) return "à l'instant";
        if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
        if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
        return `le ${MH.date(ts)}`;
    }

    // ── SEGMENTS (lecteur + thème) ──
    const SEGMENTS = [
            { id: 'segDir',     key: 'readingDir',  def: 'rtl' },
            { id: 'segMode',    key: 'readMode',    def: 'page' },
            { id: 'segQuality', key: 'quality',     def: 'high' },
            { id: 'segLang',    key: 'readingLang', def: 'fr,en' },
            { id: 'segTheme',   key: 'theme',       def: 'dark' },
            { id: 'segDensite', key: 'densite',     def: 'confortable' },
            { id: 'segEchelle', key: 'echelle',     def: '100' },
            { id: 'segAnimations', key: 'animations', def: 'systeme' },
            { id: 'segDaltonisme', key: 'daltonisme', def: 'aucune' },
            { id: 'segEncre',   key: 'encre',       def: 'non' },
            { id: 'segEncreFlash', key: 'encre_flash', def: 'oui' },
            { id: 'segActiviteFoyer', key: 'activite_foyer', def: 'oui' },   // SOC-06
    ];
    function initSegments() {
        const map = SEGMENTS;
        // PLT-11 : ce choix reste à l'appareil, pas au compte. La page repart :
        // la taille et les flèches se posent avant la première peinture.
        const tele = document.getElementById('segTele');
        if (tele) {
            tele.checked = document.documentElement.hasAttribute('data-tele');
            tele.onchange = () => {
                try { localStorage.setItem('inko_tele', tele.checked ? '1' : '0'); } catch (e) { toast('Le stockage de ce navigateur est bloqué.'); return; }
                location.reload();
            };
        }
        map.forEach(({ id, key, def }) => {
            const seg = document.getElementById(id);
            if (!seg) return;
            const cur = window.Storage.getPref(key) || def;
            // Un choix oui / non est un interrupteur, pas deux boutons.
            if (seg.type === 'checkbox') {
                seg.checked = cur === 'oui';
                seg.onchange = async () => {
                    const val = seg.checked ? 'oui' : 'non';
                    const envoi = savePref(key, val);
                    if (key === 'encre') window.Theme.applyEncre(val);
                    peindreRaz();
                    await envoi;
                    toast('Enregistré', 1200);
                };
                return;
            }
            seg.querySelectorAll('button').forEach(b => {
                b.classList.toggle('active', b.dataset.val === cur);
                b.setAttribute('aria-pressed', String(b.dataset.val === cur));
                b.onclick = async () => {
                    seg.querySelectorAll('button').forEach(x => {
                        x.classList.toggle('active', x === b);
                        x.setAttribute('aria-pressed', String(x === b));
                    });
                    const envoi = savePref(key, b.dataset.val);   // l'effet n'attend pas le hub
                    if (key === 'theme') window.Theme.apply(b.dataset.val);
                    // Appliquée tout de suite : on choisit une densité en
                    // la regardant, pas en imaginant ce qu'elle donnera.
                    if (key === 'densite') window.Theme.applyDensite(b.dataset.val);
                    if (key === 'echelle') window.Theme.applyEchelle(b.dataset.val);
                    if (key === 'animations') window.Theme.applyMouvement();
                    if (key === 'daltonisme') window.Theme.applyDaltonisme(b.dataset.val);
                    peindreRaz();
                    await envoi;
                    toast('Enregistré', 1200);
                };
            });
        });
        peindreRaz();

        // Contenu adulte (audit N20) — stocké à part (MH.nsfwAllowed, lu par
        // les cartes de l'accueil/catalogue/recherche), pas dans les prefs lecteur
        // ── Mode invité ──
        // Le seul réglage de cette page dont l'oubli coûte des données :
        // on le dit au moment de l'activer, pas seulement dans le bandeau.
        const segInvite = /** @type {HTMLInputElement|null} */ (document.getElementById('segInvite'));
        if (segInvite) {
            try { segInvite.checked = window.Storage?.getPref?.('modeInvite') === true; } catch (e) { /* defaut */ }
            segInvite.onchange = () => {
                const on = segInvite.checked;
                try { window.Storage?.setPref?.('modeInvite', on); } catch (e) { /* rien */ }
                window.MH?.bandeauInvite?.();
                toast(on
                    ? 'Mode invité : plus rien n’est inscrit dans l’historique'
                    : 'Mode normal : tes lectures sont de nouveau enregistrées', 2200);
            };
        }

        // ── Mode strict (CNF-08) ──
        // Rechargement : la politique du navigateur se pose au chargement,
        // et on ne la retire pas d'une page déjà ouverte.
        // A11-09 : la voix se reconnaît sur l'appareil, ou pas du tout.
        const choixVoix = /** @type {HTMLInputElement|null} */ (document.getElementById('segCommandesVoix'));
        if (choixVoix && typeof window.SpeechRecognition?.available === 'function') {
            const aide = document.getElementById('segCommandesVoixAide'), phrase = aide.textContent;
            // L'app Windows a l'API sans la reconnaissance. On ne le demande pas à `available()` au
            // chargement : là où le service manque, l'appel peut fermer la page entière.
            document.getElementById('rowCommandesVoix').hidden = !!window.__TAURI__;
            try { choixVoix.checked = localStorage.getItem('inko_commandes_voix') === '1'; } catch (e) { /* stockage bloqué */ }
            choixVoix.onchange = async () => {
                const voulu = choixVoix.checked;
                choixVoix.disabled = true;
                try {
                    await MH.charger('assets/js/commandes-vocales.js');
                    if (voulu) {
                        await window.MHCommandes.activer((etape) => { aide.textContent = etape; });
                        toast('Commandes vocales prêtes dans le lecteur et sur l’accueil', 4000);
                    } else window.MHCommandes.desactiver();
                } catch (e) {
                    choixVoix.checked = !voulu;
                    MH.toastErreur(e, { quoi: 'Les commandes vocales n’ont pas pu être allumées.' });
                } finally { choixVoix.disabled = false; aide.textContent = phrase; }
            };
        }
        const segStrict = /** @type {HTMLInputElement|null} */ (document.getElementById('segStrict'));
        if (segStrict) {
            segStrict.checked = window.MH.modeStrict?.() === true;
            segStrict.onchange = () => {
                const voulu = segStrict.checked;
                window.MH.poserModeStrict(voulu);
                toast(voulu ? 'Mode strict : tout passe par le hub' : 'Mode normal', 1200);
                setTimeout(() => location.reload(), 600);
            };
        }

        const segNsfw = document.getElementById('segNsfw');
        if (segNsfw) {
            const cur = window.MH.nsfwAllowed() ? '1' : '0';
            segNsfw.querySelectorAll('button').forEach(b => {
                b.classList.toggle('active', b.dataset.val === cur);
                b.setAttribute('aria-pressed', String(b.dataset.val === cur));
                b.onclick = () => {
                    segNsfw.querySelectorAll('button').forEach(x => {
                        x.classList.toggle('active', x === b);
                        x.setAttribute('aria-pressed', String(x === b));
                    });
                    window.MH.setNsfwAllowed(b.dataset.val === '1');
                    toast(b.dataset.val === '1'
                        ? 'Contenu adulte visible (flou retiré)'
                        : 'Contenu adulte flouté', 1600);
                };
            });
            // CPT-11 : sur un profil enfant, le hub retire déjà ces œuvres ; le
            // choix n'a pas de sens et reste « Flouté ».
            if (window.API?.user && window.API.parental) {
                window.API.parental().then((r) => {
                    if (!r || !r.actif) return;
                    window.MH.setNsfwAllowed(false);
                    const ligne = segNsfw.closest('.set-row');
                    ligne.querySelector('.set-row-desc').textContent = 'Profil enfant : ces œuvres sont retirées par le hub.';
                    segNsfw.hidden = true;
                }).catch(() => { /* hors ligne */ });
            }
        }
    }

    // ── DONNÉES ──
    function bindData() {
        document.getElementById('btnExport').addEventListener('click', async () => {
            if (!API.isLoggedIn()) { toast('Connecte-toi pour exporter'); return; }
            try {
                const data = await API.me.exportData();
                const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url; a.download = `inko-export-${new Date().toISOString().slice(0,10)}.json`;
                a.click(); URL.revokeObjectURL(url);
                toast('Export téléchargé');
            } catch (e) { MH.toastErreur(e); }
        });

        document.getElementById('btnExportChiffre')?.addEventListener('click', async () => { await window.MHRubriques.ouvrir('donnees'); window.MH.sauvegardeChiffree?.exporter(); });

        // Import d'une sauvegarde JSON
        const importFile = document.getElementById('importFile');
        document.getElementById('btnImport')?.addEventListener('click', () => {
            if (!API.isLoggedIn()) { toast('Connecte-toi pour importer'); return; }
            importFile?.click();
        });
        importFile?.addEventListener('change', async () => {
            const file = importFile.files?.[0];
            if (!file) return;
            try {
                let data = JSON.parse(await file.text());
                // Sauvegarde chiffrée : on la déchiffre ici, la phrase ne part pas.
                await window.MHRubriques.ouvrir('donnees');
                if (window.MH?.sauvegardeChiffree?.estChiffree(data)) {
                    const phrase = await window.MH.sauvegardeChiffree.demanderPhrase({ titre: 'Restaurer une sauvegarde chiffrée', confirmer: false });
                    if (phrase === null) return;
                    data = await window.MH.sauvegardeChiffree.dechiffrer(data, phrase);
                }
                if (!data || (!data.donnees && !data.tables && !data.favorites && !data.library && !data.progress)) {
                    toast('Fichier invalide'); return;
                }
                const r = await API.me.importData(data);
                const c = r.imported || {};
                const ecartees = MH.resumeIgnores ? MH.resumeIgnores(c) : '';
                toast(`Import : ${c.favorites || 0} favoris, ${c.progress || 0} progressions` + (ecartees ? ` — ${ecartees}` : '')
                    + (r.sauvegarde ? ' · état précédent sauvegardé' : ''), ecartees ? 8000 : 3500);   // DAT-14
            } catch (e) { MH.toastErreur(e); }
            finally { importFile.value = ''; }
        });

        document.getElementById('btnTraces')?.addEventListener('click', feuilleTraces);

        document.getElementById('btnClearHistory').addEventListener('click', async () => {
            if (!API.isLoggedIn()) { toast('Connecte-toi'); return; }
            if (!await MH.confirm('Effacer tout ton historique de lecture ? (favoris conservés)', { danger: true, okText: 'Effacer' })) return;
            try { await API.me.clearHistory(); toast('Historique effacé'); }
            catch (e) { MH.toastErreur(e); }
        });

        document.getElementById('btnDeleteAccount')?.addEventListener('click', async () => {
            const password = await MH.prompt('Supprimer le compte', { message: 'Action irréversible. Entre ton mot de passe pour confirmer — ou, sur l’ordinateur qui héberge Inko, tape SUPPRIMER.', placeholder: 'Mot de passe ou SUPPRIMER', okText: 'Supprimer' });
            if (password === null) return;
            try {
                await API.auth.deleteAccount(password);
                toast('Compte supprimé. À bientôt.');
                setTimeout(() => { window.location.href = 'accueil.html'; }, 1000);
            } catch (e) { MH.toastErreur(e); }
        });
    }

    // ── CNF-11 : effacer mes traces ──
    // Un seul endroit pour ce qui dit ce qu'on a lu ou regardé, avec la liste
    // de ce qui part. La bibliothèque, les téléchargements et les réglages ne
    // sont jamais dans le lot.
    const TRACES_CLES = ['inko_pos_fine', 'inko_tts_reprise', 'inko_notified', 'inko_sync_journal', 'inko_lib_newcount', 'inko_lib_lastcheck'];
    const TRACES_PREFIXES = ['inko_verif:'];
    const TRACES_SESSION = ['inko_catalogue_ctx', 'inko_catalogue_place'];
    /** Les clés de l'appareil qui sont des traces (et seulement elles). */
    function clesTraces(cles) {
        return cles.filter(k => TRACES_CLES.includes(k) || TRACES_PREFIXES.some(p => k.startsWith(p)));
    }
    /** Les caches du service worker qui gardent couvertures et réponses vues, jamais les téléchargements. */
    function cachesTraces(noms) {
        return noms.filter(n => n !== 'inko-offline' && /-(covers|runtime)$/.test(n));
    }
    async function effacerTracesAppareil() {
        let n = 0;
        try {
            const cles = clesTraces(Object.keys(localStorage));
            cles.forEach(k => localStorage.removeItem(k)); n += cles.length;
            TRACES_SESSION.forEach(k => sessionStorage.removeItem(k));
        } catch (e) { window.MH?.err?.('parametres.js', e); }
        if ('caches' in window) {
            for (const c of cachesTraces(await caches.keys())) if (await caches.delete(c)) n++;
        }
        API.oublierLectures();   // vignettes, chapitres traduits ou dits, personnages
        return n;
    }
    async function feuilleTraces() {
        try { await MH.charger('assets/js/feuille.js'); } catch (e) { MH.toastErreur?.(e); return; }
        const connecte = API.isLoggedIn();
        const choix = [
            { id: 'appareil', libelle: 'Ce que cet appareil garde en mémoire', detail: 'Couvertures et pages vues gardées en cache, positions de lecture fines, reprise de la lecture vocale, chapitres traduits, personnages des romans, journal de synchronisation.', oui: true },
            connecte && { id: 'historique', libelle: 'Historique de lecture', detail: 'Progression et activité, sur ton compte. Les séries suivies et les chapitres lus restent.', oui: false },
            connecte && { id: 'notifications', libelle: 'Notifications', detail: 'Toutes, lues ou non, sauf les archivées.', oui: false },
        ].filter(Boolean);
        const corps = document.createElement('div');
        corps.className = 'set-traces';
        corps.innerHTML = MH.html`${choix.map(c => MH.html`<label class="set-trace"><input type="checkbox" data-trace="${c.id}"${MH.brut(c.oui ? ' checked' : '')}><span><b>${c.libelle}</b><small>${c.detail}</small></span></label>`)}
            <p class="set-traces-note">Restent : ta bibliothèque, tes listes et tes notes, tes chapitres téléchargés, tes réglages.</p>`;
        MH.feuille({ titre: 'Effacer mes traces', hauteur: 'rapide', contenu: corps, actions: [{ libelle: 'Effacer', principal: true, onClick: async (f) => {
            const pris = [...corps.querySelectorAll('[data-trace]:checked')].map(x => x.dataset.trace);
            if (!pris.length) { toast('Rien de coché'); return; }
            const faits = [];
            try {
                if (pris.includes('appareil')) { await effacerTracesAppareil(); faits.push('appareil'); }
                if (pris.includes('historique')) { await API.me.clearHistory(); faits.push('historique'); }
                if (pris.includes('notifications')) { await API.notifications.effacer('toutes'); window.MH.refreshNotifBadge?.(); faits.push('notifications'); }
            } catch (e) { MH.toastErreur(e); }
            f.fermer();
            if (faits.length) toast(`Traces effacées : ${faits.map(x => ({ appareil: 'cet appareil', historique: 'historique', notifications: 'notifications' })[x]).join(', ')}`);
        } }] });
    }
    MH._traces = { clesTraces, cachesTraces };

    // ── COMPTES LIÉS (AniList) + Musique ──
    async function bindConnections() {
        // Bouton "Ouvrir le lecteur" de musique
        document.getElementById('btnReplayTour')?.addEventListener('click', () => MH.startTour());
        document.getElementById('btnDiagVoir')?.addEventListener('click', afficherDiagnostic);
        document.getElementById('btnLicences')?.addEventListener('click', afficherLicences);
        document.getElementById('btnJournalVoir')?.addEventListener('click', afficherJournal);
        // HUB-09 : oublier les plantages gardés (sur l'appareil, et sur le hub pour un administrateur).
        document.getElementById('btnPlantagesEffacer')?.addEventListener('click', async () => {
            window.MH.effacerPlantages?.();
            if (window.API?.user?.role === 'admin') { try { await window.API.effacerPlantagesHub(); } catch (e) { MH.err('plantages', e); } }
            MH.toast('Plantages effacés');
            const zone = document.getElementById('diagSortie');
            if (zone && !zone.hidden) { await window.MHRubriques.ouvrir('aide'); zone.textContent = await window.MH.diagnostic.construire(); }
        });
        document.getElementById('btnDiagCopier')?.addEventListener('click', async () => { await window.MHRubriques.ouvrir('aide'); window.MH.diagnostic.copier({ zone: document.getElementById('diagSortie'), bouton: document.getElementById('btnDiagVoir') }); });

    // ── Vider le cache ──
    // Après une mise à jour, la fenêtre desktop (ou la PWA) peut rester sur
    // d'anciens fichiers en cache et afficher un écran figé/incohérent. Ce
    // bouton remet l'app à neuf SANS toucher aux données : on préserve la
    // session, les réglages et le cache hors-ligne des chapitres téléchargés.
    (function () {
        const btn = document.getElementById('btnClearCache');
        const st  = document.getElementById('cacheStatus');
        if (!btn) return;
        btn.addEventListener('click', async () => {
            const ok = await MH.confirm(
                "L’app va se recharger à neuf. Ton compte, ta bibliothèque, ta progression et tes chapitres téléchargés hors-ligne sont conservés.",
                { title: 'Vider le cache ?', okText: 'Vider le cache' }
            );
            if (!ok) return;
            btn.disabled = true;
            const before = st.textContent;
            st.textContent = 'Nettoyage en cours…';
            try {
                let n = 0;
                if ('caches' in window) {
                    for (const k of await caches.keys()) {
                        // 'inko-offline' = chapitres téléchargés par l'utilisateur : on n'y touche pas
                        if (k === 'inko-offline') continue;
                        if (await caches.delete(k)) n++;
                    }
                }
                // Force le service worker à repartir sur la version courante
                if ('serviceWorker' in navigator) {
                    const regs = await navigator.serviceWorker.getRegistrations();
                    await Promise.all(regs.map(r => r.update().catch(() => r.unregister())));
                }
                st.textContent = 'Rechargement…';
                MH.toast('Copies de l’app effacées');
                setTimeout(() => location.reload(), 900);
            } catch (e) {
                window.MH?.err?.('parametres.js', e);
                st.textContent = before;
                btn.disabled = false;
                MH.toast('Les fichiers gardés n’ont pas pu être effacés. Ferme les autres onglets d’Inko, puis réessaie.', 5200);
            }
        });
    })();

    // ── Carte Application : version + mises à jour ──
    (async function () {
        const vEl = document.getElementById('appVersion');
        const st = document.getElementById('appUpdateStatus');
        const btnDl = document.getElementById('btnDownloadUpdate');
        const btnCk = document.getElementById('btnCheckUpdate');
        if (!vEl) return;
        async function check(manual) {
            try {
                if (manual) { btnCk.disabled = true; st.textContent = 'Vérification…'; }
                // Appuyer sur le bouton, c'est demander une réponse
                // FRAÎCHE : on court-circuite le cache de six heures. Le
                // chargement de page, lui, s'en contente.
                const r = await MH.appUpdates.check({ forcer: !!manual });
                vEl.textContent = r.current ? 'v' + r.current : '(développement)';
                // Seulement dans l'application installée (DSK-02).
                const avant = document.getElementById('rangVersionPrecedente');
                if (avant) avant.hidden = !r.current;
                if (r.hasUpdate) {
                    st.textContent = 'Nouvelle version disponible : v' + r.latest
                        + (r.echec ? ' (relevé daté)' : '');
                    btnDl.hidden = false;
                } else if (!r.current) {
                    st.textContent = 'Version de développement — mises à jour non applicables.';
                    btnDl.hidden = true;
                } else if (r.echec) {
                    // Ne PAS dire « tu as la dernière version ».
                    //
                    // C'est ce que cette page affichait dès que GitHub ne
                    // répondait pas : `hasUpdate` valait `false`, et rien ne
                    // distinguait « vérifié, rien de neuf » de « je n'ai pas
                    // pu regarder ». Un utilisateur repartait rassuré sur une
                    // vérification qui n'avait pas eu lieu.
                    st.textContent = 'Vérification impossible : ' + r.echec;
                    btnDl.hidden = !r.latest;
                } else {
                    st.textContent = 'Tu as la dernière version';
                    btnDl.hidden = true;
                }
            } catch (e) { st.textContent = 'Vérification impossible (hors-ligne ?)'; }
            finally { btnCk.disabled = false; }
        }
        btnCk?.addEventListener('click', () => check(true));
        btnDl?.addEventListener('click', () => MH.appUpdates.install());
        const btnAvant = document.getElementById('btnVersionPrecedente');
        btnAvant?.addEventListener('click', async () => {
            btnAvant.disabled = true;
            try { await MH.appUpdates.revenir(); } finally { btnAvant.disabled = false; }
        });
        check(false);
    })();

    document.getElementById('btnOpenMusic')?.addEventListener('click', () => {
            if (window.MH?.openMusic) MH.openMusic();
            
        });

        // Composant unifié + ligne de synchro AniList contextuelle
        const el = document.getElementById('settingsConnections');
        if (el && MH.renderConnections) await MH.renderConnections(el, { onChange: renderAniListSyncRow });
        renderAniListSyncRow();
    }

    // Bouton "Synchroniser ma bibliothèque" visible uniquement si AniList est lié
    function renderAniListSyncRow() {
        const row = document.getElementById('anilistSyncRow');
        if (!row) return;
        if (window.AniList && AniList.isLinked()) {
            row.innerHTML = '';
            const sync = document.createElement('button');
            sync.className = 'btn btn-secondary btn-sm';
            sync.innerHTML = MH.html`${MH.brut(MH.icon('refresh', 16))}<span>Synchroniser ma bibliothèque vers AniList</span>`;
            sync.addEventListener('click', () => syncLibraryToAniList(sync));
            row.appendChild(sync);
        } else {
            row.innerHTML = '';
        }
    }

    // Pousse la progression de la bibliothèque vers AniList (best-effort)
    // Synchro complète vers AniList — version robuste.
    // AniList limite à ~30 requêtes/min : on ESPACE les écritures (2,1 s) et on
    // ATTEND Retry-After en cas de 429 au lieu d'échouer en silence (avant, la
    // synchro « se bloquait » vers 8 œuvres : toutes les suivantes étaient des
    // 429 avalés par un catch muet).
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    async function syncLibraryToAniList(btn) {
        if (!API.isLoggedIn()) { toast('Connecte-toi à Inko'); return; }
        btn.disabled = true; const orig = btn.textContent;
        try {
            const [favs, prog] = await Promise.all([API.me.favorites(), API.me.progress()]);
            // TOUTE la bibliothèque est poussée vers AniList : chaque œuvre sans
            // statut explicite est marquée « planned » (À lire / Planning) pour
            // qu'elle apparaisse quand même sur AniList. Avant, seules les œuvres
            // avec progression OU statut partaient (→ la plupart étaient ignorées).
            const targets = favs.map(f => {
                const p = prog[f.mangaId];
                const opts = { status: f.status || 'planned' };
                if (p?.chapter) opts.progress = Math.floor(p.chapter);
                return { f, opts };
            });

            let ok = 0, notFound = 0, failed = 0;
            for (let i = 0; i < targets.length; i++) {
                const { f, opts } = targets[i];
                btn.textContent = `Sync… ${i + 1}/${targets.length}`;
                let attempt = 0;
                while (attempt < 2) {
                    attempt++;
                    try {
                        const mid = await AniList.mediaId(f.title);
                        if (!mid) { notFound++; break; }
                        await AniList.syncEntry(mid, opts);
                        ok++; break;
                    } catch (e) {
                        if (e.status === 429 && attempt < 2) {
                            const waitS = Math.min(120, e.retryAfter || 60);
                            btn.textContent = `Limite AniList — pause ${waitS}s…`;
                            await sleep(waitS * 1000);
                        } else { failed++; break; }
                    }
                }
                await sleep(2100);   // ~28 écritures/min, sous la limite AniList
            }
            const bits = [`${ok} synchronisée(s) sur ${targets.length}`];
            if (notFound) bits.push(`${notFound} introuvable(s) sur AniList`);
            if (failed)   bits.push(`${failed} échec(s)`);
            toast(bits.join(' · '));
        } catch (e) { MH.toastErreur(e); }
        finally { btn.disabled = false; btn.textContent = orig; }
    }
    // ── Diagnostic ────────────────────────────────────────
    //
    // `MH.errors` retient les cent dernières erreurs JavaScript depuis
    // toujours. Rien ne les avait jamais montrées : elles vivaient dans une
    // variable qu'il fallait connaître et lire depuis la console du navigateur.
    // Le rapport lui-même est construit par diagnostic.js, partagé avec le
    // centre d'aide (HUB-02).

    // Le bouton BASCULE : il affiche, puis il masque. Sans aria-expanded il
    // annonce « Afficher » dans les deux etats, et rien ne dit qu'un panneau
    // s'est ouvert plus bas. Meme defaut que la cloche de notifications.
    /* ── FEA-04 : le journal de la bibliothèque, lisible ──────
     *
     * Le 9 novembre, 993 retraits en deux minutes ont vidé une bibliothèque,
     * et rien ne disait d'où ils venaient. Chaque événement porte désormais
     * son origine (DAT-02) ; ce journal la rend en clair, en regroupant ce qui
     * s'est passé dans la même minute, depuis le même appareil :
     *   « 12:11 — 497 séries retirées, depuis cet ordinateur ».
     */
    const VERBES_JOURNAL = {
        favorite: ['série ajoutée', 'séries ajoutées'],
        unfavorite: ['série retirée', 'séries retirées'],
        status_change: ['statut changé', 'statuts changés'],
        rating: ['note posée', 'notes posées'],
    };
    function provenance(origine) {
        if (!origine) return '';
        const [client, , lieu = ''] = String(origine).split(' · ');
        if (/automate/.test(origine)) return 'depuis un programme automatique';
        if (client === 'android') return 'depuis le téléphone';
        if (client === 'bureau') return 'depuis l’application de bureau';
        return lieu.startsWith('local') ? 'depuis cet ordinateur' : 'depuis un autre appareil du réseau';
    }
    function regrouperJournal(evenements) {
        const groupes = [];
        for (const e of evenements || []) {
            if (!VERBES_JOURNAL[e.type]) continue;
            const minute = String(e.at || '').slice(0, 16);
            const dernier = groupes[groupes.length - 1];
            if (dernier && dernier.type === e.type && dernier.minute === minute && dernier.origine === (e.origine || null)) dernier.n++;
            else groupes.push({ type: e.type, minute, at: e.at, origine: e.origine || null, n: 1, titre: e.title || null });
        }
        return groupes.map(g => {
            const [un, plusieurs] = VERBES_JOURNAL[g.type];
            const quoi = g.n === 1 ? (g.titre ? `${un} : « ${g.titre} »` : `1 ${un}`) : `${g.n} ${plusieurs}`;
            const ou = provenance(g.origine);
            return { at: g.at, quoi, ou, texte: [quoi, ou].filter(Boolean).join(', '), n: g.n, type: g.type };
        });
    }
    window.MH._regrouperJournal = regrouperJournal;   // exposé pour les tests

    async function afficherJournal() {
        const zone = document.getElementById('journalSortie');
        const bouton = document.getElementById('btnJournalVoir');
        if (!zone) return;
        const dire = (ouvert) => { if (!bouton) return; bouton.setAttribute('aria-expanded', String(ouvert)); bouton.textContent = ouvert ? 'Masquer' : 'Afficher'; };
        if (!zone.hidden) { zone.hidden = true; dire(false); return; }
        let lignes = [];
        try { lignes = regrouperJournal(await API.me.events(500)).slice(0, 40); }
        catch (e) { MH.toastErreur(e); return; }
        zone.innerHTML = lignes.length
            ? lignes.map(l => `<li class="${l.type === 'unfavorite' && l.n >= 10 ? 'journal-alerte' : ''}"><time datetime="${MH.esc(l.at)}">${MH.esc(MH.date(l.at))} ${MH.esc(new Date(l.at).toLocaleTimeString(MH.locale ? MH.locale() : 'fr-FR', { hour: '2-digit', minute: '2-digit' }))}</time> — <span>${MH.esc(l.quoi)}</span>${l.ou ? `<span class="journal-ou">${MH.esc(l.ou)}</span>` : ''}</li>`).join('')
            : '<li>Aucun changement récent dans la bibliothèque.</li>';
        zone.hidden = false;
        dire(true);
    }

    // Le texte est écrit à la construction (scripts/build/gen-licences.js) : lancé
    // depuis les sources, le fichier n'existe pas, et NOTICE.md fait foi.
    async function afficherLicences() {
        const zone = document.getElementById('licencesSortie');
        const bouton = document.getElementById('btnLicences');
        const dire = (ouvert) => { bouton.setAttribute('aria-expanded', String(ouvert)); bouton.textContent = ouvert ? 'Masquer' : 'Afficher'; };
        if (!zone.hidden) { zone.hidden = true; dire(false); return; }
        if (!zone.textContent) {
            try {
                const r = await fetch('assets/licences.txt');
                if (!r.ok) throw new Error(String(r.status));
                zone.textContent = await r.text();
            } catch (e) { toast('La liste accompagne les versions installées. Depuis les sources, voir NOTICE.md.'); return; }
        }
        zone.hidden = false;
        dire(true);
    }

    async function afficherDiagnostic() {
        const zone = document.getElementById('diagSortie');
        if (!zone) return;
        const bouton = document.getElementById('btnDiagVoir');
        const dire = (ouvert) => bouton?.setAttribute('aria-expanded', String(ouvert));
        if (!zone.hidden) { zone.hidden = true; dire(false); return; }
        await window.MHRubriques.ouvrir('aide');
        zone.textContent = await window.MH.diagnostic.construire();
        zone.hidden = false;
        dire(true);
        zone.focus();
    }

    // ── Ton PC (application mobile uniquement) ─────────────
    // Le téléphone est autonome ; cette carte dit s'il est appairé, quand il
    // s'est synchronisé pour la dernière fois, et ce qui attend d'être envoyé.
    function carteTonPc() {
        const carte = document.getElementById('cardTonPc');
        if (!carte || !window.INKO_MOI_LOCAL) return;
        carte.hidden = false;
        MH.charger('assets/js/parametres-telephone.js');
        // « Connecter un appareil » n'a pas de sens SUR le téléphone.
        const appareils = document.getElementById('cardAppareils');
        appareils?.querySelector('[data-appairer]')?.closest('.set-row')?.setAttribute('hidden', '');
        appareils?.querySelector('[data-appareils]')?.closest('.set-row')?.setAttribute('hidden', '');
        const peindre = () => {
            const r = window.INKO_SYNCHRO?.resume?.() || { appaire: !!window.INKO_HUB, enAttente: 0 };
            const etat = document.getElementById('pcEtat');
            const detail = document.getElementById('pcDetail');
            const btn = document.getElementById('pcSync');
            document.getElementById('pcLierLabel').textContent = r.appaire ? 'Changer de PC' : 'Connecter un PC';
            if (!r.appaire) {
                etat.textContent = 'Aucun PC appairé';
                detail.textContent = 'Tes données restent sur ce téléphone.';
                btn.hidden = true;
                return;
            }
            btn.hidden = false;
            etat.textContent = window.INKO_HORS_LIGNE ? 'PC injoignable — mode autonome' : 'PC appairé';
            const quand = r.derniere ? 'Dernière synchro ' + MH.relTime(new Date(r.derniere).toISOString()) : 'Jamais synchronisé';
            detail.textContent = quand
                + (r.enAttente ? ` · ${r.enAttente} modification${r.enAttente > 1 ? 's' : ''} en attente` : '')
                + (r.conflits ? ` · ${r.conflits} à trancher` : '')
                + (r.erreur && !window.INKO_HORS_LIGNE ? ' · ' + r.erreur : '')
                + (window.INKO_HUB ? ' · ' + window.INKO_HUB : '');
        };
        const peindreConflits = () => {
            const zone = document.getElementById('pcConflits');
            const ul = document.getElementById('pcConflitsListe');
            const liste = window.INKO_SYNCHRO?.conflits?.() || [];
            if (!zone || !ul) return;
            zone.hidden = !liste.length;
            const quand = (t) => (t ? MH.relTime(new Date(t).toISOString()) : '');
            ul.innerHTML = liste.map(c => `<li class="pc-conflit">
                <strong>${MH.esc(c.titre)}</strong> — ${c.type === 'statut' ? 'statut' : 'position'} changé des deux côtés
                <div class="pc-conflit-choix">
                    <button type="button" class="btn btn-secondary btn-sm" data-conflit="${MH.esc(c.id)}" data-garder="telephone">Garder « ${MH.esc(c.telephone)} »<small>ce téléphone${c.telephoneAt ? ' · ' + MH.esc(quand(c.telephoneAt)) : ''}</small></button>
                    <button type="button" class="btn btn-secondary btn-sm" data-conflit="${MH.esc(c.id)}" data-garder="pc">Garder « ${MH.esc(c.pc)} »<small>ton PC${c.pcAt ? ' · ' + MH.esc(quand(c.pcAt)) : ''}</small></button>
                </div></li>`).join('');
            ul.querySelectorAll('[data-conflit]').forEach(b => b.addEventListener('click', async () => {
                ul.querySelectorAll('button').forEach(x => { x.disabled = true; });
                await window.INKO_SYNCHRO.resoudre(b.dataset.conflit, b.dataset.garder);
                peindreConflits();
            }));
        };
        peindre();
        peindreConflits();
        window.addEventListener('inko:synchro-etat', peindre);
        window.addEventListener('inko:synchro-etat', peindreConflits);

        // Le journal : ce qui est parti, arrivé, refusé. Un refus est une
        // modification que le PC n'aura jamais — on la montre en premier plan.
        const ICONES = { envoi: 'upload', rapatriement: 'download', refus: 'interdit', interrompu: 'pause', injoignable: 'reseau', echec: 'alerte' };
        const peindreJournal = () => {
            const j = window.INKO_SYNCHRO?.journal?.() || [];
            const bloc = document.getElementById('pcJournal');
            const liste = document.getElementById('pcJournalListe');
            if (!bloc || !liste) return;
            bloc.hidden = !j.length;
            liste.innerHTML = j.slice(0, 50).map(e => `<li class="pc-j-${MH.esc(e.type)}">
                <span aria-hidden="true">${MH.icon(ICONES[e.type] || 'horloge', 16)}</span>
                <span>${MH.esc(e.libelle)}${e.n > 1 ? ` (×${e.n})` : ''}${e.type === 'refus' ? ' — refusé par le PC, non appliqué' : ''}${e.detail ? `<small> · ${MH.esc(e.detail)}</small>` : ''}</span>
                <time datetime="${new Date(e.t).toISOString()}">${MH.relTime(new Date(e.t).toISOString())}</time></li>`).join('');
        };
        peindreJournal();
        window.addEventListener('inko:synchro-etat', peindreJournal);
        document.getElementById('pcSync')?.addEventListener('click', async (e) => {
            const b = e.currentTarget;
            b.disabled = true; b.textContent = 'Synchronisation…';
            try { await window.INKO_SYNCHRO?.synchroniser?.(); } finally { b.disabled = false; b.textContent = 'Synchroniser maintenant'; peindre(); }
        });
        document.getElementById('pcLier')?.addEventListener('click', () => window.INKO_changerHub?.());
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', carteTonPc);
    else carteTonPc();

    // ── FEA-28 : liseuses (OPDS) ─────────────────────────
    // Le jeton n'est montré qu'UNE fois, à la création : le serveur n'en garde
    // que l'empreinte. L'adresse proposée est celle du hub sur le réseau —
    // jamais 127.0.0.1, qui désignerait la liseuse elle-même.
    function adresseOpds(liens) {
        const boucle = /^(localhost|127\.|\[?::1\]?$)/.test(location.hostname);
        if (!boucle && /^https?:$/.test(location.protocol)) return location.origin + '/api/opds';
        return (liens || [])[0] || location.origin + '/api/opds';
    }
    /** « Copier » à côté d'une valeur montrée une seule fois (liseuses, flux). */
    async function copierChamp(e) {
        const b = e.target.closest('[data-copier]');
        if (!b) return;
        const code = document.getElementById(b.dataset.copier);
        try { await navigator.clipboard.writeText(code.textContent); MH.toast?.('Copié'); }
        catch (err) {
            const r = document.createRange(), sel = window.getSelection();
            r.selectNodeContents(code);
            sel.removeAllRanges(); sel.addRange(r);
            MH.toast?.('Copie refusée par le navigateur — le texte est sélectionné, fais Ctrl+C');
        }
    }
    async function carteOpds() {
        const carte = document.getElementById('cardOpds');
        if (!carte || window.INKO_MOI_LOCAL || !window.API?.isLoggedIn?.() || !API.me.opds) return;
        let etat;
        try { etat = await API.me.opds(); } catch (e) { return; }   // serveur plus ancien : pas de carte
        carte.hidden = false;
        const $ = (id) => document.getElementById(id);
        const peindre = () => {
            $('opdsEtat').textContent = etat.actif ? 'Accès ouvert' : 'Accès fermé';
            $('opdsDetail').textContent = !etat.actif
                ? 'La liseuse reçoit un jeton à elle, jamais ton mot de passe. Tu peux le retirer à tout moment.'
                : (etat.utiliseLe ? `Dernière visite d’une liseuse ${MH.relTime(etat.utiliseLe)}.`
                    : 'Aucune liseuse ne s’est encore connectée.')
                  // INT-02 : un jeton d'avant la synchronisation KOReader ne la permet pas.
                  + (etat.koreader === false ? ' Pour synchroniser KOReader, crée un nouveau jeton.' : '');
            $('btnOpdsCreer').textContent = etat.actif ? 'Nouveau jeton' : 'Ouvrir l’accès';
            $('btnOpdsRevoquer').hidden = !etat.actif;
            // INT-01 : un serveur plus ancien ne connaît pas ce réglage.
            $('opdsLigneProgression').hidden = !etat.actif || etat.progression === undefined;
            $('opdsProgression').checked = !!etat.progression;
        };
        $('opdsProgression').addEventListener('change', async (e) => {
            const voulu = e.target.checked;
            try { await API.me.reglerOpds({ progression: voulu }); etat = { ...etat, progression: voulu }; }
            catch (err) { MH.toastErreur(err, 'Le réglage n’a pas pu être enregistré.'); peindre(); }
        });
        peindre();
        $('btnOpdsCreer').addEventListener('click', async () => {
            if (etat.actif && !await MH.confirm('La liseuse déjà réglée devra recevoir le nouveau jeton.', {
                title: 'Remplacer le jeton ?', okText: 'Remplacer' })) return;
            try {
                const r = await API.me.creerOpds();
                $('opdsAdresse').textContent = adresseOpds(r.liens);
                $('opdsAdresse2').textContent = adresseOpds(r.liens) + '/v2';
                $('opdsKoreader').textContent = adresseOpds(r.liens).replace(/\/opds$/, '/koreader');
                $('opdsKomga').textContent = adresseOpds(r.liens).replace(/\/opds$/, '/komga');   // INT-10
                $('opdsUtilisateur').textContent = r.utilisateur;
                $('opdsJeton').textContent = r.jeton;
                $('opdsFiche').hidden = false;
                etat = { ...etat, actif: true, utiliseLe: null };
                peindre();
            } catch (e) { MH.toast?.('L’accès n’a pas pu être ouvert — réessaie'); }
        });
        $('btnOpdsRevoquer').addEventListener('click', async () => {
            if (!await MH.confirm('Les liseuses réglées ne pourront plus lire ta bibliothèque.', {
                title: 'Fermer l’accès des liseuses ?', danger: true, okText: 'Fermer l’accès' })) return;
            try { await API.me.revoquerOpds(); } catch (e) { MH.toast?.('L’accès n’a pas pu être fermé — réessaie'); return; }
            $('opdsFiche').hidden = true;
            $('opdsJeton').textContent = '';
            etat = { ...etat, actif: false };
            peindre();
            MH.toast?.('Accès des liseuses fermé');
        });
        carte.addEventListener('click', copierChamp);
    }
    // ── MAJ-06 : flux RSS et agenda ICS ─────────────────
    // Même principe que les liseuses : les adresses portent un jeton montré
    // UNE fois, révocable seul.
    async function carteFlux() {
        const carte = document.getElementById('cardFlux');
        if (!carte || window.INKO_MOI_LOCAL || !window.API?.isLoggedIn?.() || !API.me.flux) return;
        let etat;
        try { etat = await API.me.flux(); } catch (e) { return; }   // serveur plus ancien : pas de carte
        carte.hidden = false;
        const $ = (id) => document.getElementById(id);
        const peindre = () => {
            $('fluxEtat').textContent = etat.actif ? 'Adresses ouvertes' : 'Adresses fermées';
            $('fluxDetail').textContent = !etat.actif
                ? 'Chaque adresse contient un jeton à elle : qui la connaît peut lire ces deux flux, rien d’autre. Tu peux la couper à tout moment.'
                : (etat.utiliseLe ? `Dernière lecture ${MH.relTime(etat.utiliseLe)}.` : 'Aucun lecteur de flux ni agenda ne les a encore lues.');
            $('btnFluxCreer').textContent = etat.actif ? 'Nouvelles adresses' : 'Créer les adresses';
            $('btnFluxRevoquer').hidden = !etat.actif;
        };
        peindre();
        $('btnFluxCreer').addEventListener('click', async () => {
            if (etat.actif && !await MH.confirm('Les anciennes adresses cesseront de marcher : il faudra donner les nouvelles au lecteur de flux et à l’agenda.', {
                title: 'Remplacer les adresses ?', okText: 'Remplacer' })) return;
            try {
                const r = await API.me.creerFlux();
                $('fluxRss').textContent = r.rss;
                $('fluxIcs').textContent = r.ics;
                $('fluxFiche').hidden = false;
                etat = { ...etat, actif: true, utiliseLe: null };
                peindre();
            } catch (e) { MH.toastErreur?.(e); }
        });
        $('btnFluxRevoquer').addEventListener('click', async () => {
            if (!await MH.confirm('Le lecteur de flux et l’agenda ne recevront plus rien.', {
                title: 'Couper les adresses ?', danger: true, okText: 'Couper' })) return;
            try { await API.me.revoquerFlux(); } catch (e) { MH.toastErreur?.(e); return; }
            $('fluxFiche').hidden = true;
            $('fluxRss').textContent = ''; $('fluxIcs').textContent = '';
            etat = { ...etat, actif: false };
            peindre();
            MH.toast?.('Adresses coupées');
        });
        carte.addEventListener('click', copierChamp);
    }

    // En mode local, la session s'ouvre après le chargement : on attend API.ready.
    const lancerOpds = async () => { try { await window.API?.ready; } catch (e) { /* vu dans carteOpds */ } carteOpds(); carteFlux(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', lancerOpds);
    else lancerOpds();
})();
