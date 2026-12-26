// sources-fiche.js — tout sur une source, dans une seule fiche (UXD-108)
//
// La liste n'en montre que le nom, l'état et « Choisir ». Le reste s'ouvre ici :
// ce que la source propose, sa semaine, les sites qu'elle contacte, et chaque
// action avec son nom. sources.js tient la liste et ce qu'on sait de chacune.
(function () {
    'use strict';

    /** Une source que le téléphone charge lui-même (SRC-13) : ses réglages sont sur lui. */
    const duTelephone = (id) => !!window.INKO_MIHON?.attendue(id);

    /** La fiche ouverte : { id, corps, feuille }. Une seule à la fois. */
    let ouverte = null;

    const libelleParcourir = (s) => (!MH.isSourceEnabled(s.id) ? 'La réactiver' : s.id === window.MHSources.etat.active ? 'Ouvrir le catalogue' : 'Parcourir');

    function ouvrir(id) {
        const s = window.MHSources.trouver(id);
        if (!s || !MH.feuille) return;
        const corps = document.createElement('div');
        corps.className = 'fs';
        ouverte = { id, corps, feuille: null };
        remplir();
        corps.addEventListener('click', (e) => {
            const b = /** @type {HTMLElement} */ (e.target).closest('button');
            if (b) agir(b);
        });
        corps.addEventListener('change', (e) => { if (/** @type {HTMLElement} */ (e.target).matches('[data-fs="activer"]')) basculer(id); });
        ouverte.feuille = MH.feuille({
            titre: s.name, sansTete: true, hauteur: 'filtres', contenu: corps,
            actions: [
                { libelle: 'Tester', onClick: () => tester(id) },
                { libelle: libelleParcourir(s), principal: true, onClick: () => parcourir(id) },
            ],
            // La liste a pu être réécrite entre-temps : le clavier revient à la même source.
            onFermeture: () => {
                ouverte = null;
                if (!document.activeElement || document.activeElement === document.body) /** @type {HTMLElement|null} */ (document.querySelector(`.source-card [data-fiche="${CSS.escape(id)}"]`))?.focus({ preventScroll: true });
            },
        });
    }

    /** La liste vient d'être relue : la fiche ouverte dit la même chose qu'elle. */
    function rafraichir() {
        if (!ouverte) return;
        const s = window.MHSources.trouver(ouverte.id);
        if (!s) { ouverte.feuille?.fermer(); return; }
        const dit = ouverte.corps.querySelector('.source-test-result'), actif = /** @type {HTMLElement} */ (document.activeElement);
        const cle = ouverte.corps.contains(actif) ? actif.dataset.fs : '';
        remplir();
        if (dit?.textContent) ouverte.corps.querySelector('.source-test-result').replaceWith(dit);
        if (cle) /** @type {HTMLElement} */ (ouverte.corps.querySelector(`[data-fs="${cle}"]`))?.focus();
        ouverte.feuille?.majPied(1, libelleParcourir(s));
    }

    function remplir() {
        const { corps, id } = ouverte;
        const { etat, lettre, estTexte, contenuDe, badgeContenu, descriptionDe, origineDepot, pastilleSante, souci } = window.MHSources;
        const s = window.MHSources.trouver(id), h = etat.sante.get(id);
        const ligne = (quoi, icone, nom, detail = '', fin = 'chevron') => MH.html`<li><button type="button" class="fs-ligne${quoi === 'desinstaller' ? ' fs-danger' : ''}" data-fs="${quoi}">
            ${MH.brut(MH.icon(icone, 20))}<span>${nom}</span>${detail ? MH.html`<small>${detail}</small>` : ''}${fin ? MH.brut(MH.icon(fin, 16)) : ''}</button></li>`;
        const place = window.MHSources.place(id);
        corps.innerHTML = MH.html`
            <div class="fs-tete">
                ${lettre(s.name)}
                <div class="fs-titres">
                    <h2 class="fs-nom">${s.name}</h2>
                    <p class="fs-genre"><span>${estTexte(s) ? 'Romans et livres' : 'Mangas'}</span> · <span>${window.MHSourceActuelle.langue(s.lang)}</span> ${badgeContenu(contenuDe(s))}</p>
                </div>
                <button type="button" class="fs-fermer" data-fs="fermer" aria-label="Fermer">${MH.brut(MH.icon('fermer', 20))}</button>
            </div>
            ${s.description ? MH.html`<p class="fs-desc">${descriptionDe(s)}</p>` : ''}
            ${origineDepot(s.depot)}
            ${souci(s, h)}
            <section class="fs-sante" aria-label="Son état">
                ${semaine(h)}
                <div class="fs-etat">${pastilleSante(h) || MH.html`<div class="src-sante"><span class="src-sante-point"></span>Pas encore interrogée depuis le démarrage</div>`}
                    ${MH.brut(mesuresSante(h))}</div>
                ${derniere(h)}
                <p class="source-test-result" data-test-result="${id}" role="status"></p>
            </section>
            ${id === 'gutenberg' ? MH.html`<div id="catalogueLocal" class="cat-local" hidden></div>` : ''}
            <ul class="fs-lignes">
                <li><label class="fs-ligne">${MH.brut(MH.icon('puzzle', 20))}<span>Utiliser cette source</span><input type="checkbox" role="switch" class="bascule" data-fs="activer" ${MH.isSourceEnabled(id) ? MH.brut('checked') : ''}></label></li>
                ${etat.admin || duTelephone(id) ? ligne('reglages', 'gear', 'Réglages', 'Langues, qualité, rythme') : ''}
                ${ligne('essayer', 'play', 'Essayer sur une série', 'Sans la choisir')}
                ${s.baseUrl ? ligne('site', 'globe', 'Ouvrir le site', hote(s.adresse || s.baseUrl), 'externe') : ''}
                ${ligne('journal', 'fileText', 'Journal', 'Ses derniers appels')}
                ${s.serveur || s.romans ? '' : ligne('versions', 'layers', 'Versions', `v${s.version}`)}
                ${place.rang > 1 ? ligne('monter', 'upload', 'Remonter dans ma liste', `${place.rang} sur ${place.total}`, '') : ''}
            </ul>
            <section class="fs-sites"><h3>Sites contactés</h3>
                ${s.isolee ? MH.html`<p class="source-isolee">Tourne à part, sans accès au serveur. Sites permis : ${(s.hotes || []).join(', ') || 'aucun'}</p>` : ''}
                ${MH.brut(hotesHTML(s))}
            </section>
            ${etat.admin && !s.serveur && !s.romans ? MH.html`<ul class="fs-lignes">${ligne('desinstaller', 'corbeille', 'Désinstaller', '', '')}</ul>` : ''}`;
        catalogueLocal(corps.querySelector('#catalogueLocal'), etat.admin);
    }

    /** Un bouton de la fiche. Les réglages, l'adresse et le journal s'ouvrent par-dessus. */
    async function agir(b) {
        const s = window.MHSources.trouver(ouverte.id);
        const quoi = b.dataset.fs || (b.dataset.adresse ? 'adresse' : b.dataset.site ? 'site' : '');
        const faire = {
            fermer: () => ouverte.feuille.fermer(),
            reglages: () => reglagesSource(s),
            essayer: () => essayer(s.id),
            site: () => ouvrirSite(s.adresse || s.baseUrl),
            journal: () => journal(s.id),
            versions: () => journalVersions(s),
            monter: () => window.MHSources.monter(s.id),
            adresse: () => changerAdresse(s, window.MHSources.rendre),
            desinstaller: () => desinstaller(s),
        }[quoi];
        if (!faire) return;
        b.disabled = true;
        try { await faire(); } finally { b.disabled = false; }
    }

    function parcourir(id) {
        if (!MH.isSourceEnabled(id)) { basculer(id); return; }
        API.sources.current = id;
        location.href = 'catalogue.html';
    }

    // Une source désactivée est exclue de la recherche multi-sources et ne peut
    // pas devenir la source active (audit §9) : on bascule vers une autre.
    function basculer(id) {
        const eteinte = MH.setSourceDisabled(id, MH.isSourceEnabled(id));
        if (eteinte) quitter(id);
        MH.toast(eteinte ? 'Source désactivée' : 'Source réactivée');
        window.MHSources.rendre();
    }
    function quitter(id) {
        if (API.sources.current !== id) return;
        const autre = window.MHSources.etat.sources.find((s) => s.id !== id && MH.isSourceEnabled(s.id));
        if (autre) API.sources.current = autre.id;
    }

    async function desinstaller(s) {
        if (!await MH.confirm(`Désinstaller l’extension « ${s.name} » ?`, { message: 'Elle sera retirée de tes sources. Tu pourras la réinstaller ici à tout moment.', danger: true, okText: 'Désinstaller' })) return;
        try {
            await API.sources.uninstall(s.id);
            quitter(s.id);
            MH.toast('Extension désinstallée');
            window.MHSources.rendre();
        } catch (e) { MH.toastErreur(e); }
    }

    // ── Vérifier ────────────────────────────────────────────

    /** Écrit sous l'état de la source, dans la fiche si elle est encore ouverte. */
    function dire(id, texte, genre = '') {
        const out = /** @type {HTMLElement} */ (ouverte?.id === id && ouverte.corps.querySelector('.source-test-result'));
        if (out) { out.textContent = texte; out.dataset.genre = genre; out.scrollIntoView({ block: 'nearest' }); }
    }

    let enTest = false;
    async function tester(id) {
        if (enTest) return;
        enTest = true;
        dire(id, 'Test en cours…');
        try {
            const r = await API.sources.test(id);
            dire(id, r.ok ? `Répond${Number.isFinite(r.ms) ? ` en ${formaterMs(r.ms)}` : ''} (${r.count} résultat${r.count > 1 ? 's' : ''})` : `Échec : ${r.error || 'pas de réponse'}`, r.ok ? 'bon' : 'ko');
        } catch (e) { dire(id, 'Échec : ' + (e.message || 'pas de réponse'), 'ko'); }
        finally { enTest = false; }
        window.MHSources.rendre();      // son état a pu changer
    }

    // Le bac à sable : essayer AVANT d'activer. « Tester » ne dit que si la source
    // répond ; or elle peut répondre à une recherche et ne jamais rendre de
    // chapitres. Ici la chaîne entière se déroule sur une série, étape par étape.
    async function essayer(id) {
        const q = await MH.prompt('Essayer « ' + id + ' » sur quelle série ?', { placeholder: 'laisse vide pour prendre ce que la source met en avant' });
        if (q === null) return;            // annulé
        dire(id, 'Essai en cours…');
        try {
            const r = await API.sources.bacASable(id, q);
            if (!r.ok) throw new Error(r.error || 'essai impossible');
            dire(id, '');
            MH.alert(rapportBac(r), { title: 'Essai de « ' + id + ' »' });
        } catch (e) { dire(id, 'Échec : ' + (e.message || 'pas de réponse'), 'ko'); }
    }

    // Le rapport du bac a sable, en TEXTE. Une etape par ligne, avec son
    // temps : c'est la forme qui se colle dans un ticket.
    //
    // Pas de HTML, et ce n'est pas un detail : ces lignes contiennent des
    // titres d'oeuvres et des messages d'erreur venus d'un SITE TIERS.
    // Les rendre en HTML ouvrirait une injection dans la page des
    // reglages, en echange d'un gras.
    function rapportBac(r) {
        const L = [];
        if (r.titre) L.push('Série essayée : ' + r.titre);
        L.push('');
        for (const e of r.etapes || []) {
            const marque = e.ok ? 'Réussi' : 'Raté';
            const quoi = e.ok ? (e.detail || '') : (e.erreur || e.detail || 'échec');
            L.push(`${marque} : ${e.etape} (${formaterMs(e.ms)})`);
            // Un tiret, pas des espaces : la modale rend le texte en
            // `pre-line`, qui COLLAPSE les espaces de debut de ligne.
            // Verifie dans la page — l'indentation disparaissait.
            if (quoi) L.push('— ' + quoi);
        }
        L.push('');
        L.push(r.verdict || '');
        L.push('');
        L.push('Aucune source n’a été activée, et rien n’a été enregistré.');
        return L.join('\n');
    }

    // AMEL-68 : les derniers appels. « Erreur » ne distingue pas un site tombé,
    // un site qui nous limite et une source simplement lente.
    async function journal(id) {
        try {
            const j = await API.sources.log(id, 20);
            if (!j.entries.length) {
                MH.alert('Aucun appel enregistré pour cette source depuis le dernier démarrage du serveur.', { title: 'Journal — ' + id });
                return;
            }
            const lignes = j.entries.map((e) => {
                const op = `${new Date(e.at).toLocaleTimeString(MH.locale())}${e.op ? ` ${e.op}` : ''}`;
                return e.ok ? `${op} — ok en ${e.ms} ms` : `${op} — ÉCHEC (${e.status || '?'}) ${e.error || ''}`;
            });
            const n = j.entries.length;
            const taux = j.medianMs != null ? `${j.okRate}% de réussite sur les ${n} derniers appels, ${j.medianMs} ms en médiane`
                : `${j.okRate}% de réussite sur les ${n} derniers appels`;
            MH.alert([taux, '', ...lignes].join('\n'), { title: 'Journal — ' + id });
        } catch (e) { MH.toastErreur(e); }
    }

    // ── Son état ────────────────────────────────────────────
    // La vitesse et la part de requêtes perdues, mesurées sur les dernières
    // requêtes réelles (au plus 40) ; en dessous de trois, une moyenne ne
    // voudrait rien dire.
    function formaterMs(ms) { return ms >= 1000 ? `${(ms / 1000).toFixed(1).replace('.', ',')} s` : `${ms} ms`; }
    function ilYA(ts) {
        const s = Math.floor((Date.now() - ts) / 1000);
        if (s < 60) return 'à l’instant';
        if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
        if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
        return MH.date(ts);
    }
    function mesuresSante(h) {
        if (!h || !(h.requetes >= 3)) return '';
        const lente = h.latenceMs >= 3000, perdue = h.tauxEchec >= 20;
        const parts = [];
        if (h.latenceMs != null) parts.push(`<span${lente ? ' class="src-mesure-alerte"' : ''}>${MH.esc(formaterMs(h.latenceMs))}</span>`);
        parts.push(`<span${perdue ? ' class="src-mesure-alerte"' : ''}>${h.tauxEchec} % d’échecs</span>`);
        return `<div class="src-mesures" title="Médiane des temps de réponse et part des requêtes échouées, sur les ${h.requetes} dernières">${parts.join(' · ')} <span class="src-mesures-base">sur ${h.requetes} requêtes</span></div>`;
    }

    /** SRC-06 : sept jours, une barre par jour. Rien tant que la source n'a pas servi. */
    function barres(h) {
        const hist = h && h.historique;
        if (!hist || hist.dispo == null) return '';
        const noms = ['il y a 6 j', 'il y a 5 j', 'il y a 4 j', 'il y a 3 j', 'avant-hier', 'hier', 'aujourd’hui'];
        return MH.html`<span class="src-histo" role="img" aria-label="${`Disponibilité sur 7 jours : ${String(hist.dispo).replace('.', ',')} %`}">${hist.jours.map((j, i) => {
            const d = j.dispo;
            const classe = d == null ? 'src-jour-vide' : d >= 95 ? 'src-jour-ok' : d >= 60 ? 'src-jour-moyen' : 'src-jour-ko';
            const titre = d == null ? `${noms[i]} : pas appelée` : `${noms[i]} : ${d} % de réussite (${j.oks + j.fails} requêtes)`;
            return MH.html`<i class="${'src-jour ' + classe}" style="${'--h:' + (d == null ? 8 : Math.max(12, d)) + '%'}" title="${titre}"></i>`;
        })}</span>`;
    }

    function semaine(h) {
        const b = barres(h);
        if (!b) return '';
        return MH.html`<div class="fs-semaine"><p class="fs-taux"><b>${String(h.historique.dispo).replace('.', ',')} %</b> <span>de réussite sur 7 jours</span></p>${b}</div>`;
    }
    /** La dernière panne, une fois passée : en cours, l'état la dit déjà. */
    function derniere(h) {
        const p = h && h.historique && h.historique.dernierePanne;
        return p && h.streak < 3 ? MH.html`<p class="fs-panne">Dernière panne ${ilYA(p.at)} : ${p.cause}</p>` : '';
    }

    // ── Les sites qu'elle contacte ──────────────────────────
    /**
     * Les hôtes qu'une source va contacter — AVANT de l'activer.
     *
     * La page n'affichait que `baseUrl`, le site lui-même. Or beaucoup de
     * sources servent leurs planches depuis des CDN distincts, et elles
     * les DÉCLARENT : `imageHosts`. WeebCentral en annonce quatre
     * (planeptune.us, lastation.us, lowee.us, compsci88.com), SushiScan
     * deux. Aucun n'apparaissait nulle part.
     *
     * Ce n'est pas de la curiosité : ces hôtes élargissent la liste
     * blanche du proxy d'images. `image.controller.js` le dit —
     * « ajouter une source n'ouvre que ce que cette source annonce », et
     * sans le proxy le lecteur charge en direct, « exposant l'IP de
     * l'utilisateur au site source à chaque page tournée ». Activer une
     * source, c'est donc décider quels serveurs verront passer sa
     * lecture. On ne décide pas d'une chose qu'on ne voit pas.
     *
     * La ligne d'explication ne sort que s'il Y A des hôtes en plus :
     * sur une source qui se sert elle-même, elle n'apprendrait rien.
     */
    function hote(u) {
        try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return String(u || '').trim(); }
    }

    function hotesHTML(s) {
        const isAdmin = API.user?.role === 'admin';
        const origine = hote(s.baseUrl);
        const site = s.adresse ? hote(s.adresse) : origine;
        const images = (s.imageHosts || []).map(h => String(h || '').trim().toLowerCase())
            .filter(h => h && h !== site);
        const puce = (h, titre) => `<span class="source-hote" title="${MH.esc(titre)}">${MH.esc(h)}</span>`;
        return `<div class="source-hotes">
            ${site ? puce(site, s.adresse ? `Nouvelle adresse du site, au lieu de ${origine}` : 'Le site de la source') : ''}
            ${s.adresse ? `<span class="source-hotes-note">a déménagé (avant : ${MH.esc(origine)})</span>` : ''}
            ${isAdmin && s.baseUrl ? `<button class="btn btn-ghost btn-sm source-hote-modifier" data-adresse="${MH.esc(s.id)}" title="Le site a déménagé : indiquer sa nouvelle adresse">Changer l’adresse</button>` : ''}
            ${images.map(h => puce(h, 'Sert les images de cette source')).join('')}
            ${images.length ? `<span class="source-hotes-note">${images.length === 1
        ? 'Les images viennent d’un autre serveur. L’activer l’autorise lui aussi.'
        : `Les images viennent de ${images.length} autres serveurs. Les activer les autorise aussi.`}</span>` : ''}
        </div>`;
    }

    function changerAdresse(s, apres) {
        if (!MH.feuille) return;
        const corps = document.createElement('div');
        corps.className = 'src-adresse';
        corps.innerHTML = MH.html`
            <p>Si ${s.name} a changé de nom de domaine, indique sa nouvelle adresse. Inko y enverra ses requêtes à la place de <strong>${hote(s.baseUrl)}</strong>.</p>
            <label class="set-row-label" for="srcAdresse">Nouvelle adresse</label>
            <input class="set-input" id="srcAdresse" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://" value="${s.adresse || ''}">
            <p class="src-adresse-aide">Vérifie l’adresse sur une page officielle du site : une fausse adresse verrait passer tout ce que tu lis sur cette source.</p>
            <p class="src-adresse-erreur" role="alert"></p>`;
        const champ = /** @type {HTMLInputElement} */ (corps.querySelector('#srcAdresse'));
        const err = corps.querySelector('.src-adresse-erreur');
        const enregistrer = async (f, valeur) => {
            err.textContent = '';
            try {
                await API.enregistrerReseau({ adresses: { [s.id]: valeur } });
                f?.fermer?.();
                MH.toast(valeur ? 'Nouvelle adresse enregistrée. Appuie sur « Tester » pour vérifier.' : 'Adresse d’origine rétablie');
                apres();
            } catch (e) { err.textContent = e.message || 'Enregistrement impossible'; champ.focus(); }
        };
        const actions = [];
        if (s.adresse) actions.push({ libelle: 'Revenir à l’adresse d’origine', onClick: (f) => enregistrer(f, '') });
        actions.push({ libelle: 'Enregistrer', principal: true, onClick: (f) => enregistrer(f, champ.value.trim()) });
        MH.feuille({ titre: 'Adresse de ' + s.name, hauteur: 'filtres', contenu: corps, actions });
        setTimeout(() => champ.focus(), 50);
    }

    async function ouvrirSite(adresse) {
        let u;
        try { u = new URL(adresse); } catch (e) { MH.toast('Adresse du site invalide'); return; }
        if (u.protocol !== 'https:' && u.protocol !== 'http:') { MH.toast('Adresse du site invalide'); return; }
        const invoke = window.__TAURI__?.core?.invoke;
        let ouvert = false;
        if (invoke) {
            // Une app de bureau plus ancienne n'a pas la commande : on
            // retombe alors sur le navigateur par défaut.
            try { await invoke('ouvrir_site', { adresse: u.href }); ouvert = true; } catch (e) { ouvert = false; }
        }
        if (!ouvert) window.open(u.href, '_blank', 'noopener');
        MH.toast('Une fois la vérification passée, appuie sur « Tester ».');
    }

    // ── Ses réglages, ses versions ──────────────────────────
    /**
     * SRC-04 : la feuille des réglages d'une source. Ce qui s'y trouve est
     * DÉCLARÉ par l'extension (langues, qualité…), plus le rythme de
     * vérification que le hub offre à toutes. La page ne connaît aucun
     * réglage d'avance : elle peint ce qu'on lui décrit.
     */
    async function reglagesSource(s) {
        if (!MH.feuille) return;
        const la = duTelephone(s.id) ? window.INKO_MIHON : API.sources;
        let r;
        try { r = await la.reglages(s.id); } catch (e) { MH.toastErreur(e); return; }
        const corps = document.createElement('form');
        corps.className = 'src-reglages';
        const champ = (x, n) => {
            const id = 'srcReg-' + n, v = r.valeurs[x.cle];
            const aide = x.aide ? MH.html`<span class="src-reglages-aide" id="${id + '-aide'}">${x.aide}</span>` : '';
            const decrit = x.aide ? MH.brut(`aria-describedby="${id}-aide"`) : '';
            if (x.type === 'toggle') {
                return MH.html`<label class="src-reglages-ligne src-reglages-case"><input type="checkbox" id="${id}" data-cle="${x.cle}" ${decrit} ${v ? MH.brut('checked') : ''}>
                    <span>${x.libelle}</span></label>${aide}`;
            }
            if (x.type === 'multi') {
                return MH.html`<fieldset class="src-reglages-choix" data-cle="${x.cle}" ${decrit}><legend>${x.libelle}</legend>${x.options.map((o) =>
                    MH.html`<label class="src-reglages-case"><input type="checkbox" value="${o.valeur}" ${v.includes(o.valeur) ? MH.brut('checked') : ''}><span>${o.libelle}</span></label>`)}</fieldset>${aide}`;
            }
            if (x.type === 'texte') {
                const secret = /pass|token|mot de passe|contraseña|senha|пароль/i.test(x.cle + ' ' + x.libelle);
                return MH.html`<div class="src-reglages-ligne"><label for="${id}">${x.libelle}</label>
                    <input class="set-input" id="${id}" data-cle="${x.cle}" type="${secret ? 'password' : 'text'}" value="${v}" autocomplete="off" autocapitalize="off" spellcheck="false" ${decrit}></div>${aide}`;
            }
            return MH.html`<div class="src-reglages-ligne"><label for="${id}">${x.libelle}</label>
                <select class="set-input" id="${id}" data-cle="${x.cle}" ${decrit}>${x.options.map((o) =>
                    MH.html`<option value="${o.valeur}" ${o.valeur === v ? MH.brut('selected') : ''}>${o.libelle}</option>`)}</select></div>${aide}`;
        };
        corps.innerHTML = MH.html`${r.souci ? MH.html`<p class="src-reglages-aide">${r.souci}</p>` : ''}${r.reglages.length ? r.reglages.map(champ) : MH.html`<p>Cette extension n’a aucun réglage.</p>`}<p class="src-adresse-erreur" role="alert"></p>`;
        const lire = (/** @type {any} */ c) => (c.tagName === 'FIELDSET' ? [...c.querySelectorAll('input:checked')].map((x) => x.value) : c.type === 'checkbox' ? c.checked : c.value);
        const avant = new Map([...corps.querySelectorAll('[data-cle]')].map((c) => [c, JSON.stringify(lire(c))]));
        const err = corps.querySelector('.src-adresse-erreur');
        corps.addEventListener('submit', (e) => e.preventDefault());
        MH.feuille({ titre: 'Réglages de ' + s.name, hauteur: 'filtres', contenu: corps, actions: r.reglages.length ? [
            { libelle: 'Enregistrer', principal: true, onClick: async (f) => {
                // Seulement ce qui a changé : une extension peut réagir à chaque réglage reçu.
                const v = {};
                for (const [c, d] of avant) if (JSON.stringify(lire(c)) !== d) v[/** @type {HTMLElement} */ (c).dataset.cle] = lire(c);
                err.textContent = '';
                try {
                    await la.enregistrerReglages(s.id, v);
                    f?.fermer?.();
                    MH.toast('Réglages de ' + s.name + ' enregistrés');
                } catch (e) { err.textContent = e.message || 'Enregistrement impossible'; }
            } }] : [{ libelle: 'Fermer', principal: true, onClick: (f) => f?.fermer?.() }] });
    }

    async function journalVersions(s) {
        const corps = document.createElement('div');
        corps.className = 'versions-journal';
        corps.innerHTML = MH.html`<p class="versions-actuelle">Installée : v${s.version}</p><div class="spinner-inline"></div>`;
        MH.feuille({ titre: 'Versions de ' + s.name, hauteur: 'edition', contenu: corps,
            actions: [{ libelle: 'Fermer', principal: true, onClick: (f) => f.fermer() }] });
        let versions = [];
        try { versions = (await API.sources.versions(s.id)).versions || []; }
        catch (e) { corps.innerHTML = MH.html`<p class="versions-vide">${e.network ? 'Réseau indisponible.' : (e.data && e.data.error) || e.message}</p>`; return; }
        corps.innerHTML = versions.length
            ? MH.html`<p class="versions-actuelle">Installée : v${s.version}</p><ol class="versions-liste">${versions.map(v => MH.html`<li${v.version === s.version ? MH.brut(' class="versions-installee"') : ''}>
                <h3>v${v.version}${v.date ? MH.html` <span>· ${MH.date ? MH.date(v.date) : v.date}</span>` : ''}${v.version === s.version ? MH.brut(' <span>· installée</span>') : ''}</h3>
                <ul>${v.notes.map(n => MH.html`<li>${n}</li>`)}</ul></li>`)}</ol>`
            : MH.html`<p class="versions-actuelle">Installée : v${s.version}</p><p class="versions-vide">${s.depot ? 'Ce dépôt ne publie pas de journal des versions.' : 'Aucun journal publié pour cette extension.'}</p>`;
    }

    // ── Les titres de Gutenberg, sur le hub (FEA-10) ────────
    //
    // Chercher sans réseau, et sans attendre Gutendex. Le téléchargement est
    // un geste explicite : rien ne part tant que personne n'a appuyé.
    async function catalogueLocal(el, isAdmin) {
        if (!el) return;
        let etat;
        try { etat = await API.sources.catalogue(); }
        catch (e) { return; }                        // sans hub : rien à proposer
        if (!etat.present && !isAdmin) return;
        el.innerHTML = etat.present
            ? `<span>${MH.esc(etat.titres.toLocaleString(document.documentElement.lang || 'fr'))} titres cherchables hors ligne, relevés le ${MH.esc(MH.date(etat.date))}.</span>
               ${isAdmin ? '<button class="btn btn-secondary btn-sm" data-cat="prendre">Mettre à jour</button><button class="btn btn-ghost btn-sm" data-cat="effacer">Supprimer</button>' : ''}`
            : `<span>Garder la liste des titres ici : recherche immédiate, même sans réseau.</span>
               <button class="btn btn-secondary btn-sm" data-cat="prendre">Télécharger la liste (6 Mo)</button>`;
        el.hidden = false;
        const agir = (quoi, fn, fait) => el.querySelector(`[data-cat="${quoi}"]`)?.addEventListener('click', async (ev) => {
            const b = ev.currentTarget;
            b.disabled = true; b.textContent = 'En cours…';
            try { await fn(); MH.toast(fait); } catch (e) { MH.toastErreur(e); }
            catalogueLocal(el, isAdmin);
        });
        agir('prendre', () => API.sources.telechargerCatalogue(), 'Liste des titres à jour');
        agir('effacer', () => API.sources.supprimerCatalogue(), 'Liste des titres supprimée');
    }

    window.MHFicheSource = { ouvrir, rafraichir, barres, formaterMs, ilYA, hote, ouvrirSite, changerAdresse, reglages: reglagesSource };
})();
