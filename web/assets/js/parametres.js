// parametres.js — Page Paramètres
(function () {
    'use strict';

    const toast = (m, duree) => window.MH?.toast(m, duree);
    // Ce que les modules de cette page lisent ici : eux ne gardent rien de commun.
    const L = {
        get ilYA() { return ilYA; }, get renderBackups() { return renderBackups; }, get renderDesktop() { return renderDesktop; },
        get renderFileSync() { return renderFileSync; }, get renderGestes() { return renderGestes; }, get renderInstance() { return renderInstance; },
        get renderRaccourcis() { return renderRaccourcis; }, get retirerCartesDeCompte() { return retirerCartesDeCompte; }, get toast() { return toast; },
        get afficherDiagnostic() { return afficherDiagnostic; }, get afficherJournal() { return afficherJournal; },
        get afficherLicences() { return afficherLicences; },
    };
    const { bindConnections } = window.MHParametres.anilist(L);
    const { carteFlux, carteOpds } = window.MHParametres.liseuses(L);
    const { renderBackups, renderFileSync } = window.MHParametres.sauvegardes(L);
    const { echecsRecents, renderAccount } = window.MHParametres.compte(L);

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
                const pli = q && carte.querySelector('details .set-row:not(.sr-filtre)')?.closest('details');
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
                toast(obtenu ? 'Inko démarrera avec l’ordinateur' : 'Démarrage automatique désactivé');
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


    window.MH._renderBackups = () => renderBackups();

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
        return noms.filter(n => n !== 'inko-offline' && (n === 'inko-fiches' || /-(covers|runtime)$/.test(n)));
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

    // En mode local, la session s'ouvre après le chargement : on attend API.ready.
    const lancerOpds = async () => { try { await window.API?.ready; } catch (e) { /* vu dans carteOpds */ } carteOpds(); carteFlux(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', lancerOpds);
    else lancerOpds();
})();
