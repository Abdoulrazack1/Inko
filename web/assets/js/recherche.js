// recherche.js — Recherche globale multi-sources (refonte audit §11)
//  · recherche live (débounce + garde anti-concurrence)
//  · regroupement PAR TITRE plutôt que par source (dédup multi-sources)
//  · badge « déjà dans ma bibliothèque »
//  · cartes enrichies (statut) + suggestions personnalisées à vide
(function () {
    'use strict';
    /**
     * Distance de Damerau-Levenshtein, bornee.
     *
     * Bornee parce qu'on ne s'en sert que pour « c'est a une faute pres » :
     * calculer la distance exacte entre « blulok » et un titre de quarante
     * caracteres ne sert a rien, et 496 series x plusieurs mots chacune, a
     * chaque frappe, se paie. Des qu'une ligne du tableau depasse le plafond,
     * on sort : la distance reelle ne peut plus redescendre.
     *
     * Damerau et non Levenshtein simple : la faute la plus courante au clavier
     * est l'inversion de deux lettres (« bleu » pour « blue »), et Levenshtein
     * la compte pour deux.
     */
    window.MH.distanceMots = function (a, b, max) {
        a = String(a || ''); b = String(b || '');
        const plafond = Number.isFinite(max) ? max : Math.max(a.length, b.length);
        if (Math.abs(a.length - b.length) > plafond) return plafond + 1;
        if (!a.length) return b.length;
        if (!b.length) return a.length;
        let avantPrec = null;
        let prec = new Array(b.length + 1);
        for (let j = 0; j <= b.length; j++) prec[j] = j;
        for (let i = 1; i <= a.length; i++) {
            const cour = new Array(b.length + 1);
            cour[0] = i;
            let mini = i;
            for (let j = 1; j <= b.length; j++) {
                const cout = a[i - 1] === b[j - 1] ? 0 : 1;
                let v = Math.min(cour[j - 1] + 1, prec[j] + 1, prec[j - 1] + cout);
                if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                    v = Math.min(v, avantPrec[j - 2] + 1);   // transposition
                }
                cour[j] = v;
                if (v < mini) mini = v;
            }
            if (mini > plafond) return plafond + 1;
            avantPrec = prec; prec = cour;
        }
        return prec[b.length];
    };


    let favSet = new Set();
    let lastMerged = [];
    // DEC-08 : type et statut se lisent aussi dans l'adresse (t, st), pour
    // qu'une recherche enregistrée se rouvre avec tous ses critères.
    const enregistree = window.MHRecherches?.depuisAdresse(location.search);
    let typeFilter = enregistree?.type || 'all';   // 'all' | 'manga' | 'novel'
    // Audit AMEL-13 : filtre de statut, en plus du type.
    let statutFiltre = enregistree?.statut || 'all';   // 'all' | ongoing | completed | hiatus | cancelled
    // DEC-02 : genres inclus ou exclus, années, langues, sources.
    const F = MH.filtresRecherche;
    const K = window.MHCritere;   // titre, auteur, ISBN ou catégorie
    let filtres = F.lire(new URLSearchParams(location.search));
    let panneauOuvert = F.actifs(filtres) > 0;
    let avancees = {};        // où on en est, par série : la recherche mène droit au chapitre
    let reqSeq = 0;           // garde anti-concurrence (une réponse tardive ne remplace pas une plus récente)
    let liveTimer = null;
    let sensVoulu = new URLSearchParams(location.search).get('sens') === '1';

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('recherche');
        MH.loadSourceTypes();

        // Audit AMEL-12 : la bibliothèque est lue depuis le cache LOCAL, donc
        // avant tout `await`. Placée après `UserData.ready()` et `getFavSet()`
        // — deux appels réseau — elle n'apparaissait qu'à 1,6 s : mesurée, elle
        // n'avait plus rien d'« instantanée ni hors-ligne ».
        // FEA-24 : un lien de série partagé vers Inko ouvre la série, au lieu
        // de chercher l'URL comme un titre. Le partage arrive en `q` (Android,
        // champ de recherche) ou en `url` (cible de partage de la PWA, qui
        // envoie titre, texte et adresse séparément) ; `titre` sert quand le
        // lien ne vient d'aucune source connue — on cherche alors le titre.
        const params = new URLSearchParams(location.search);
        const lienPartage = [params.get('url'), params.get('q')].find(v => v && MH.lienSerie?.(v));
        if (lienPartage && await ouvrirSiLien(lienPartage)) return;
        let qInitial = params.get('q') || '';
        if ((!qInitial || /^\s*https?:\/\//i.test(qInitial)) && params.get('titre')) qInitial = params.get('titre');
        if (qInitial) rechercheLocale(qInitial, reqSeq);

        const input = document.getElementById('seInput');
        prochainesSources();
        // DEC-11 : « Par l'histoire » ne pèse que s'il sert ; sans lui, on cherche par titre.
        const relancer = () => { const v = input.value.trim(); if (v) run(v); };
        K.installer(relancer);
        MH.charger('assets/js/recherche-sens.js').then(() => window.MHSens.installer(relancer)).catch(() => { if (sensVoulu) { sensVoulu = false; relancer(); } });
        document.getElementById('seArreter')?.addEventListener('click', () => arreter());

        // Les ECOUTEURS D'ABORD, les donnees ensuite.
        //
        // Ils etaient poses APRES `UserData.ready()` et `getFavSet()` — deux
        // allers-retours reseau. Entre l'affichage de la page et leur retour,
        // le champ, la touche Entree et le bouton « Rechercher » ne
        // repondaient a RIEN : le controle principal de la page etait mort,
        // sans le moindre signal, aussi longtemps que durait le reseau. Sur un
        // lien lent, on tape, on appuie sur Entree, il ne se passe rien.
        //
        // Rien ici n'a besoin de `favSet` : il ne sert qu'au rendu des
        // resultats, et il est relu a ce moment-la.
        document.getElementById('seGo').addEventListener('click', () => { if (input.value.trim()) submit(input.value); else input.focus(); });
        // DEC-12 : une image choisie, collée ou déposée se cherche aussi.
        const parImage = async (fichier) => {
            try { await MH.charger('assets/js/recherche-image.js'); await window.MHRechercheImage.ouvrir(fichier); } catch (e) { MH.toastErreur(e); }
        };
        const image = (d) => [...(d?.files || [])].find((f) => f.type.startsWith('image/'));
        document.getElementById('seImageBtn').addEventListener('click', () => parImage());
        document.addEventListener('paste', (e) => { const f = image(e.clipboardData); if (f) { e.preventDefault(); parImage(f); } });
        document.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
        document.addEventListener('drop', (e) => { const f = image(e.dataTransfer); if (f) { e.preventDefault(); parImage(f); } });
        const vider = document.getElementById('seVider');
        vider.addEventListener('click', () => { input.value = ''; input.dispatchEvent(new Event('input')); input.focus(); });
        // Recherche live : débounce 300 ms dès 2 caractères (audit §11)
        input.addEventListener('input', () => {
            const v = input.value.trim();
            vider.hidden = !v;
            if (v && window.MHRechercheImage?.ouverte) window.MHRechercheImage.fermer();
            clearTimeout(liveTimer);
            renderHistory();
            if (v.length < 2) {
                reqSeq++; boutonArret(false);
                history.replaceState(history.state, '', 'recherche.html');
                rechercheLocale('', reqSeq);
                renderSuggestions();
                return;
            }
            liveTimer = setTimeout(() => run(v), window.MHSens?.actif ? 900 : 300);   // une phrase s'écrit plus longtemps qu'un titre
        });
        input.addEventListener('keydown', e => {
            if (e.key === 'Enter') { clearTimeout(liveTimer); submit(input.value); }
            else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { moveHistoryHighlight(e.key === 'ArrowDown' ? 1 : -1, e); }
        });
        // C61 : au doigt, le champ attend qu'on le touche. Le clavier s'ouvrait avec la
        // page, la figeait une seconde et couvrait les genres ou les résultats.
        if (!window.matchMedia?.('(pointer: coarse)').matches) input.focus();

        // ROB-02 : la recherche demandée par l'adresse partait APRÈS les
        // réglages, les signets et les favoris, chargés l'un après l'autre.
        // Serveur en panne, chacun réessayait : 3 à 4 s de squelettes avant
        // même de chercher, et autant avant le message d'erreur. Elle part
        // désormais tout de suite ; favoris et historique se raccrochent
        // quand ils arrivent (le cœur « déjà suivie » est un décor, pas un
        // préalable).
        const q = qInitial;
        const lancee = !!(q && input.value === '');
        if (lancee) { input.value = q; vider.hidden = false; run(q); }

        await window.UserData?.ready?.();
        try { favSet = await MH.getFavSet(); } catch (e) { window.MH?.err?.('recherche.js', e); }
        if (API.isLoggedIn()) API.me.progress().then((p) => { avancees = p || {}; poserReprises(); }).catch(() => { /* hors ligne : la fiche reste au bout du lien */ });

        // Consequence directe d'avoir avance les ecouteurs : on PEUT desormais
        // taper pendant que les donnees arrivent. Reposer `?q=` par-dessus
        // effacerait cette saisie — on ne le fait donc que si le champ est
        // reste intact.
        if (lancee) {
            window.UserData?.pushSearch?.(q);
            renderHistory();
            if (dernierRendu && groupesRecus.length) {
                lastMerged = mergeByTitle(groupesRecus, dernierRendu.opts.by ? '' : dernierRendu.q);
                renderResults(dernierRendu.q, dernierRendu.opts);
            }
        } else if (q && (input.value === '' || input.value === q)) { input.value = q; submit(q); }
        else if (!input.value.trim()) { renderHistory(); renderSuggestions(); }
    });

    // ── Historique (UserData) — navigable au clavier (audit §11) ──
    const CROIX = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    let histIdx = -1;
    const RECENTES = 6;
    function historyChips() { return [...document.querySelectorAll('#seHist li')]; }
    function moveHistoryHighlight(dir, e) {
        const chips = historyChips();
        if (!chips.length) return;
        e.preventDefault();
        histIdx = (histIdx + dir + chips.length) % chips.length;
        chips.forEach((c, i) => c.classList.toggle('kbd', i === histIdx));
        const active = chips[histIdx];
        if (active) {
            const input = document.getElementById('seInput');
            input.value = active.dataset.q;
        }
    }
    function renderHistory() {
        const el = document.getElementById('seHist');
        if (!el || !window.UserData) return;
        histIdx = -1;
        const items = UserData.getSearchHistory();
        // UXD-47 : une recherche est affichée, les anciennes n'ont rien à y faire.
        const occupe = document.getElementById('seInput').value.trim().length > 1;
        el.hidden = !items.length || occupe;
        if (el.hidden) { el.textContent = ''; return; }
        el.innerHTML = MH.html`<ul class="se-recentes">${items.slice(0, RECENTES).map((q) => MH.html`<li data-q="${q}">
                <button type="button" class="se-recente">${MH.brut(MH.icon('horloge', 16))}<span>${q}</span></button>
                <button type="button" class="se-retirer" data-del="${q}" aria-label="${`Retirer « ${q} »`}">${MH.brut(CROIX)}</button></li>`)}</ul>
            <button type="button" class="se-hist-clear" id="seHistClear">Tout effacer</button>`.toString();
        el.querySelectorAll('li').forEach((li) => {
            const q = li.dataset.q;
            li.querySelector('.se-recente').addEventListener('click', () => { document.getElementById('seInput').value = q; document.getElementById('seVider').hidden = false; submit(q); });
            li.querySelector('.se-retirer').addEventListener('click', () => {
                const reste = UserData.getSearchHistory().filter((x) => x !== q);
                UserData.clearSearchHistory(); reste.reverse().forEach((x) => UserData.pushSearch(x));
                renderHistory();
                /** @type {HTMLElement} */ (el.querySelector('.se-recente') || document.getElementById('seInput')).focus();
            });
        });
        document.getElementById('seHistClear').addEventListener('click', () => { UserData.clearSearchHistory(); renderHistory(); document.getElementById('seInput').focus(); });
    }

    // ── DEC-08 : recherches enregistrées ──
    async function enregistrerRecherche(q) {
        if (!MH.feuille) { try { await MH.charger('assets/js/feuille.js'); } catch (e) { MH.toastErreur?.(e); return; } }
        const R = window.MHRecherches;
        const crit = { q, type: typeFilter, statut: statutFiltre, filtres: F.ecrire(new URLSearchParams(), filtres).toString() };
        const res = R.resume(crit);
        const corps = document.createElement('div');
        corps.className = 'se-enreg-feuille';
        corps.innerHTML = MH.html`
            <label class="se-enreg-etiquette" for="seEnregNom">Nom</label>
            <input class="champ" id="seEnregNom" maxlength="80" value="${res ? `${q} · ${res}` : q}">
            <label class="se-enreg-alerte"><input type="checkbox" id="seEnregAlerte" checked> Me prévenir des nouveautés</label>
            <p class="se-enreg-note">Une fois par jour, Inko relance la recherche, même fermé, et t’envoie une notification si de nouvelles œuvres y entrent.</p>`.toString();
        MH.feuille({
            titre: 'Enregistrer la recherche', hauteur: 'rapide', contenu: corps,
            actions: [
                { libelle: 'Annuler', onClick: (f) => f.fermer() },
                { libelle: 'Enregistrer', principal: true, onClick: (f) => {
                    const r = R.enregistrer({ ...crit, nom: corps.querySelector('#seEnregNom').value, alerte: corps.querySelector('#seEnregAlerte').checked });
                    if (r.erreur) { MH.toast(r.erreur); return; }
                    // Le premier passage note ce qui existe déjà : la première
                    // alerte ne portera que sur les vraies nouveautés.
                    if (r.recherche.alerte) R.relancer().catch(() => {});
                    MH.toast(r.recherche.alerte ? 'Recherche enregistrée : tu seras prévenu des nouveautés' : 'Recherche enregistrée');
                    f.fermer();
                } },
            ],
        });
    }
    function recherchesHtml() {
        const R = window.MHRecherches;
        if (!R || !API.isLoggedIn()) return '';
        const liste = R.liste();
        if (!liste.length) return '';
        return MH.html`<section class="se-group" aria-label="Recherches enregistrées"><div class="se-ghead"><h2 class="se-gname">Recherches enregistrées</h2></div>
            <ul class="se-enreg-liste">${liste.map((r) => MH.html`<li data-rech="${r.id}">
                <a href="${R.adresse(r)}"><strong>${r.nom}</strong>${R.resume(r) ? MH.html`<span>${R.resume(r)}</span>` : ''}</a>
                <button type="button" class="se-cloche" data-rech-alerte aria-pressed="${r.alerte ? 'true' : 'false'}" aria-label="${`Me prévenir des nouveautés de « ${r.nom} »`}" title="Me prévenir des nouveautés">${MH.brut(MH.icon('bell', 18))}</button>
                <button type="button" class="se-retirer" data-rech-retirer aria-label="${'Retirer « ' + r.nom + ' »'}">${MH.brut(CROIX)}</button>
            </li>`)}</ul></section>`.toString();
    }
    document.addEventListener('click', (e) => {
        const li = e.target.closest('[data-rech]');
        if (!li || !window.MHRecherches) return;
        const id = li.dataset.rech;
        if (e.target.closest('[data-rech-retirer]')) {
            window.MHRecherches.retirer(id);
            (li.parentElement.children.length > 1 ? li : li.closest('section')).remove();
            MH.toast('Recherche retirée');
        } else if (e.target.closest('[data-rech-alerte]')) {
            const b = e.target.closest('[data-rech-alerte]'), oui = b.getAttribute('aria-pressed') !== 'true';
            window.MHRecherches.basculerAlerte(id, oui);
            b.setAttribute('aria-pressed', String(oui));
            MH.toast(oui ? 'Tu seras prévenu des nouveautés' : 'Alerte coupée');
        }
    });

    // ── Rien de tapé : de quoi partir quand on n'a pas de titre en tête ──
    // UXD-106 : les grilles s'arrêtent sur une rangée pleine, plus de tuile
    // seule en bas. Cinq rangées de genres au téléphone, quatre au PC ; la
    // dernière case ouvre le reste de la liste.
    const RANGEES = matchMedia('(max-width: 640px)').matches ? 5 : 4;
    const colonnes = (grille) => getComputedStyle(grille).gridTemplateColumns.split(' ').length;
    const couper = (grille, n) => [...grille.children].slice(n).forEach((c) => c.remove());
    /** Combien de genres montrer : tous, ou de quoi laisser la dernière case à « Tous les genres ». */
    function genresMontres(n, cols) {
        const cases = Math.min(Math.floor(n / cols), RANGEES) * cols;
        return !cases || n === cases ? n : cases - 1;
    }
    function renderSuggestions() {
        const out = document.getElementById('seResults');
        if (!out) return;
        const my = reqSeq;
        document.getElementById('seSub').textContent = '';
        // Ce qu'on a sur place d'abord ; chaque bloc arrive ensuite à son rythme.
        out.innerHTML = MH.html`<div id="seEnreg"></div><section class="se-group" aria-label="Par genre" id="seGenres"><div class="se-ghead"><h2 class="se-gname">Par genre</h2></div><ul class="se-genres" aria-hidden="true">${Array.from({ length: 40 }, () => MH.html`<li><span class="signe-genre"></span></li>`)}</ul></section>
            <section class="se-group" aria-label="Populaires" id="sePopulaires"><div class="se-ghead"><h2 class="se-gname">Populaires</h2><a class="se-suite" href="tendances.html">Tendances</a></div><div></div></section>`.toString();
        // Les recherches enregistrées arrivent avec les données du compte.
        Promise.resolve(window.UserData?.ready?.()).then(() => {
            if (my === reqSeq) document.getElementById('seEnreg').outerHTML = recherchesHtml();
        });
        const genres = document.getElementById('seGenres'), pop = document.getElementById('sePopulaires');
        const cols = colonnes(genres.lastElementChild);
        couper(genres.lastElementChild, cols * RANGEES);
        MH.squelette(pop.lastElementChild, { n: 12, type: 'carte' });
        API.mangas.tags().catch(() => []).then((tags) => {
            if (my !== reqSeq) return;      // une recherche est partie entre-temps
            const liste = (Array.isArray(tags) ? tags : []).filter((t) => t && t.name && (!t.group || t.group === 'genre')
                && (MH.nsfwAllowed?.() || !/hentai|smut|ecchi|adult|mature|doujin/i.test(t.name)));
            if (!liste.length) { genres.remove(); return; }
            // Les plus courants d'abord : par ordre alphabétique, « Sport » et « Surnaturel » tombaient toujours.
            const montres = genresMontres(liste.length, cols), plus = liste.length > montres;
            const ecrire = (ouvert) => {
                const lot = ouvert || !plus ? liste : window.MHGenres.choisir(liste, montres);
                genres.lastElementChild.outerHTML = MH.html`<ul class="se-genres">${lot.map((g) => MH.html`<li><a class="signe-genre" href="${'genre.html?nom=' + encodeURIComponent(g.name)}">${window.MHGenres.nom(g.name)}</a></li>`)}
                    ${plus ? MH.html`<li><button type="button" class="se-tous-genres" aria-expanded="${String(ouvert)}">${ouvert ? 'Moins de genres' : 'Tous les genres'}${ouvert ? '' : MH.html`<span aria-hidden="true">+${liste.length - montres}</span>`}</button></li>` : ''}</ul>`.toString();
                genres.querySelectorAll('a.signe-genre').forEach((a, i) => window.MHGenres.poser(a, lot[i].name));
                genres.querySelector('.se-tous-genres')?.addEventListener('click', () => {
                    ecrire(!ouvert);
                    // Ouvert : on reprend au premier genre qui vient d'apparaître. Refermé : sur la tuile.
                    /** @type {HTMLElement} */ (genres.querySelector(ouvert ? '.se-tous-genres' : `li:nth-child(${montres + 1}) > a`)).focus();
                });
            };
            ecrire(false);
        });
        API.sources.list().catch(() => []).then((l) => {
            const nom = my === reqSeq && (l || []).find((s) => s.id === API.sources.current)?.name;
            if (nom) pop.querySelector('h2').textContent = `Populaires sur ${nom}`;
        });
        API.mangas.popular({ limit: 24 }).then((d) => d.results || []).catch(() => []).then((liste) => {
            if (my !== reqSeq) return;
            if (!liste.length) { pop.remove(); return; }
            pop.lastElementChild.outerHTML = MH.html`<div class="se-grid">${liste.map((m) => MH.html`
                <a class="se-card" href="${`serie.html?id=${encodeURIComponent(m.id)}&source=${encodeURIComponent(API.sources.current)}`}">
                    <div class="se-cover"><img src="${MH.brut(MH.cover(m.cover, m.coverThumb, MH.placeholderCover(m.id)))}" alt="" loading="lazy" data-repli="${MH.placeholderCover(m.id)}"></div>
                    <div class="se-title">${m.title || m.id}</div>
                </a>`)}</div>`.toString();
            const grille = pop.lastElementChild, c = colonnes(grille);
            if (liste.length > c) couper(grille, liste.length - liste.length % c);
        });
    }

    // Recherche explicite : mémorise dans l'historique + URL, puis lance.
    // ── FEA-24 : « Ouvrir dans Inko » depuis un lien ──
    // Seulement si la source est installée : sinon la fiche s'ouvrirait sur
    // une erreur, et la recherche ordinaire reste la meilleure réponse.
    async function ouvrirSiLien(texte) {
        const l = MH.lienSerie?.(texte);
        if (!l) return false;
        let ids = [];
        try { ids = ((await API.sources.list()) || []).map(s => s.id); } catch (e) { return false; }
        const source = [l.source, ...l.autres].find(s => ids.includes(s));
        if (!source) {
            MH.toast?.(`Ce lien vient de ${l.source}, une source qui n’est pas installée ici`, 4000);
            return false;
        }
        location.replace(`serie.html?id=${encodeURIComponent(l.id)}&source=${encodeURIComponent(source)}`);
        return true;
    }

    function submit(q) {
        q = (q || '').trim();
        if (!q) return;
        if (MH.lienSerie?.(q)) { ouvrirSiLien(q).then(ok => { if (!ok) lancerRecherche(q); }); return; }
        lancerRecherche(q);
    }
    function lancerRecherche(q) {
        clearTimeout(liveTimer);
        window.UserData?.pushSearch?.(q);
        history.replaceState({}, '', 'recherche.html?q=' + encodeURIComponent(q));
        renderHistory();
        run(q);
    }

    // Sources en échec pour la recherche en cours (audit AMEL-11) et groupes
    // reçus jusqu'ici (audit AMEL-10).
    let sourcesEnEchec = [];
    let echecsOuverts = false;       // le détail reste ouvert quand la page se repeint
    const enRelance = new Set();     // sources qu'on vient de relancer

    /** La raison en trois mots ; le message complet reste au survol. */
    function raisonCourte(raison) {
        const r = String(raison || '');
        if (/\b(401|403|429)\b|refus|forbidden/i.test(r)) return 'Accès refusé par le site';
        if (/trop de temps|timeout|délai|ETIMEDOUT/i.test(r)) return 'Trop long à répondre';
        if (/\b5\d\d\b|indisponible|ENOTFOUND|ECONN/i.test(r)) return 'Site indisponible';
        return r.replace(/\s*\(réf\. [^)]*\)/, '');
    }
    let groupesRecus = [];

    // PAGE-05 : la liste des sources cherchables, et le choix qu'on en fait.
    const cherchables = (sources) => sources.filter(s => (MH.isSourceEnabled ? MH.isSourceEnabled(s.id) : true)
        && (s.capabilities || []).includes('search'));
    function montrerSources(sources) {
        window.MHRechercheSources?.peindre(sources, () => {
            // Plusieurs cases d'affilée : une seule recherche, à la fin.
            clearTimeout(liveTimer);
            const v = document.getElementById('seInput').value.trim();
            if (v) liveTimer = setTimeout(() => run(v), 600);
        });
    }
    async function prochainesSources() {
        try { montrerSources(cherchables((await API.sources.list()) || [])); } catch (e) { /* pas de choix à proposer */ }
    }
    /** Ce qui est arrivé reste à l'écran ; ce qui traîne n'est plus attendu. */
    let arreter = () => {};
    const boutonArret = (visible) => {
        const b = document.getElementById('seArreter'), a = document.getElementById('seAvance');
        if (b) b.hidden = !visible;
        if (a) { a.hidden = !visible; a.style.setProperty('--avance', '0'); }
    };
    /** Un trait sous le champ : combien de sources ont répondu. */
    const avancer = (part) => document.getElementById('seAvance')?.style.setProperty('--avance', String(part));

    async function run(q) {
        q = (q || '').trim();
        if (!q) return;
        const out = document.getElementById('seResults');
        const sub = document.getElementById('seSub');
        const my = ++reqSeq;
        // DEC-11 : l'adresse dit comment on cherche, le hub n'a pas encore répondu.
        const parSens = window.MHSens ? window.MHSens.voulu : sensVoulu;
        const by = parSens ? '' : K.pour(q);
        K.oublier();
        // Un nom d'auteur ne dit rien de l'ordre des titres.
        const proche = by && by !== 'title' ? '' : q;
        history.replaceState({}, '', 'recherche.html?q=' + encodeURIComponent(q) + (parSens ? '&sens=1' : by ? '&by=' + by : ''));
        sub.textContent = `Recherche de « ${q} »…`;
        MH.squelette(out, { n: 12, type: 'carte' });
        sourcesEnEchec = [];
        enRelance.clear();
        groupesRecus = [];
        boutonArret(false);   // reparaît dès que les sources sont interrogées
        if (parSens) {
            rechercheLocale('', my);
            if (!window.MHSens?.actif) return;      // `installer` relance dès que le hub a répondu
            try {
                const r = await window.MHSens.chercher(q);
                if (my !== reqSeq) return;
                groupesRecus = r.groups || [];
                lastMerged = mergeByTitle(groupesRecus);
                renderResults(q, { sens: true });
            } catch (e) { if (my === reqSeq) { sub.textContent = ''; MH.poserEtatErreur(out, e, { onRetry: () => run(q) }); } }
            return;
        }

        // Audit AMEL-12 : la bibliothèque est déjà en cache côté client. On
        // l'affiche IMMÉDIATEMENT, avant tout appel réseau — c'est souvent ce
        // qu'on cherche, et cela fonctionne hors-ligne.
        // Elle ne connaît que les titres.
        rechercheLocale(by && by !== 'title' ? '' : q, my);

        let sources = [];
        try { sources = (await API.sources.list()) || []; } catch (e) { /* voir repli */ }
        if (my !== reqSeq) return;
        const possibles = cherchables(sources);
        const actives = window.MHRechercheSources?.retenues(possibles) || possibles;

        const capables = K.sources(actives, by, q);
        if (actives.length && !capables.length) { lastMerged = []; renderResults(q, { by, aucuneSource: true }); return; }

        if (!actives.length) {
            // Repli sur l'appel agrégé si la liste des sources est indisponible :
            // mieux vaut une recherche non progressive que pas de recherche.
            try {
                const data = await API.mangas.searchAll(q, 36, { by });
                if (my !== reqSeq) return;
                groupesRecus = data.groups || [];
                sourcesEnEchec = groupesRecus.filter(g => g.error)
                    .map(g => ({ id: g.source, nom: g.sourceName || g.source, raison: g.error }));
                lastMerged = mergeByTitle(groupesRecus, proche);
                renderResults(q, { by });
            } catch (e) {
                if (my !== reqSeq) return;
                sub.textContent = '';
                // Taxonomie P1.6. Ici la distinction compte double : une
                // recherche qui ÉCHOUE et une recherche sans résultat se
                // ressemblaient trait pour trait, et on en concluait que
                // l'œuvre n'existait pas (SRC-02).
                MH.poserEtatErreur(out, e, { onRetry: () => run(q) });
            }
            return;
        }

        // Audit AMEL-10 : `searchAll` fait un Promise.all — on attendait donc la
        // source la PLUS LENTE (jusqu'à 15 s de délai) avant d'afficher quoi que
        // ce soit, alors que la première répond souvent en moins d'une seconde.
        // Chaque source est désormais interrogée séparément et ses résultats
        // rejoignent l'affichage dès qu'ils arrivent.
        // Qui n'a pas encore repondu. « D'autres sources repondent encore »
        // ne disait pas LESQUELLES : devant une page a moitie vide, on ne
        // savait ni combien de temps attendre, ni si le catalogue qu'on
        // visait etait deja passe. Nommer la source qui traine permet de
        // decider — attendre, ou chercher ailleurs.
        let enAttente = capables.map(s => s.name || s.id);
        let repondues = 0;
        arreter = () => {
            if (my !== reqSeq) return;
            reqSeq++;
            boutonArret(false);
            lastMerged = mergeByTitle(groupesRecus, proche);
            renderResults(q, { by, arretee: enAttente });
        };
        boutonArret(true);
        await Promise.all(capables.map(async (s) => {
            try {
                const r = await API.mangas.searchFor(s.id, { q, limit: 36, by });
                if (my !== reqSeq) return;
                K.noter(r.livre);
                groupesRecus.push({ source: s.id, sourceName: s.name, items: r.results || [] });
            } catch (e) {
                if (my !== reqSeq) return;
                // Audit AMEL-11 : une source en échec était simplement ignorée.
                // La recherche paraissait juste incomplète, sans jamais dire
                // qu'il manquait un catalogue entier.
                sourcesEnEchec.push({ id: s.id, nom: s.name || s.id, raison: e.message || 'indisponible' });
            } finally {
                if (my !== reqSeq) return;
                repondues++;
                const nom = s.name || s.id;
                enAttente = enAttente.filter(n => n !== nom);
                lastMerged = mergeByTitle(groupesRecus, proche);
                if (repondues === capables.length) boutonArret(false); else avancer(repondues / capables.length);
                renderResults(q, { by, enCours: repondues < capables.length, attendues: enAttente });
            }
        }));
    }

    // ── Recherche dans la bibliothèque (audit AMEL-12) ───────
    // Tout passait par le réseau, alors que les favoris sont déjà en cache :
    // chercher un titre qu'on possède déjà demandait d'attendre quatre sources
    // distantes, et ne marchait pas du tout hors-ligne.
    function rechercheLocale(q, my) {
        const zone = document.getElementById('seLocal');
        if (!zone) return;
        const n = (t) => (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
        const termes = n(q).split(/\s+/).filter(Boolean);
        // `getCachedLibrary()` renvoie { at, favs } et non un tableau : le lire
        // comme une liste échouait silencieusement dans le catch, et la
        // recherche locale ne rendait donc jamais rien.
        let favs = [];
        try { favs = window.Storage?.getCachedLibrary?.()?.favs || []; } catch (e) { favs = []; }
        const trouves = favs.filter(f => {
            const hay = n(f.title) + ' ' + n(f.mangaId);
            return termes.length > 0 && termes.every(t => hay.includes(t));
        }).slice(0, 12);

        if (my !== reqSeq) return;
        zone.hidden = trouves.length === 0;
        if (!trouves.length) { zone.innerHTML = ''; return; }
        zone.innerHTML = `
            <h2 class="se-gname">Dans ta bibliothèque</h2>
            <div class="se-local-grid">${trouves.map(f => `
                <a class="se-local-item" data-id="${MH.esc(f.mangaId)}" data-source="${MH.esc(f.source || '')}" href="serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || '')}">
                    <img src="${MH.cover(f.cover, MH.placeholderCover(f.mangaId))}" alt="" loading="lazy">
                    <span>${MH.esc(f.title || f.mangaId)}</span>
                </a>`).join('')}</div>`;
        poserReprises();
    }

    // ── « Voulais-tu dire … ? » (corrections) ───────────
    //
    // Une recherche sans résultat ne disait que « essaie un autre titre ».
    // Or la faute de frappe est le cas le plus courant, et on a de quoi la
    // rattraper SANS réseau : la bibliothèque est en cache local.
    //
    // La correction ne vient donc QUE de ce qu'on possède déjà. Proposer un
    // titre qu'on n'a pas serait deviner à la place de la source, et une
    // suggestion fausse coûte plus qu'une absence de suggestion.
    const SEUIL_FAUTE = (n) => (n <= 3 ? 0 : n <= 6 ? 1 : 2);

    function titresConnus() {
        try { return (window.Storage?.getCachedLibrary?.()?.favs) || []; }
        catch (e) { return []; }
    }

    /** Le titre connu le plus proche de `q`, ou null si rien n'est assez proche. */
    function corrigerRequete(q) {
        const qn = normMots(q);
        if (window.MHSens?.actif) return null;      // une histoire n'est pas un titre mal écrit
        if (qn.length < 4 || !window.MH?.distanceMots) return null;
        let meilleur = null;
        for (const f of titresConnus()) {
            const titre = f.title || '';
            const tn = normMots(titre);
            // `continue` et non `return` : cinq favoris de cette
            // bibliothèque ont un titre vide, et sortir sur le premier
            // d'entre eux annulait tout le balayage — la correction ne
            // s'affichait jamais, sans erreur nulle part.
            if (!tn) continue;
            if (tn === qn) return null;                   // déjà exact : rien à corriger
            for (const cand of [tn, ...tn.split(' ')]) {
                const seuil = SEUIL_FAUTE(Math.min(qn.length, cand.length));
                if (!seuil) continue;
                const d = MH.distanceMots(qn, cand, seuil);
                if (d <= seuil && (!meilleur || d < meilleur.d)) meilleur = { d, titre };
            }
        }
        return meilleur ? meilleur.titre : null;
    }

    // Minuscules, sans accents, ponctuation ramenée à des espaces : la forme
    // sur laquelle on compare des MOTS (normTitle, lui, colle tout).
    function normMots(t) {
        return (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
            .replace(/[^a-z0-9]+/g, ' ').trim();
    }

    // Normalise un titre pour le rapprochement (minuscules, sans accents ni ponctuation).
    function normTitle(t) {
        return (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
    }

    // Regroupe les résultats de toutes les sources PAR TITRE (audit §11) : une œuvre
    // présente sur plusieurs sources = une seule carte avec un sélecteur de source.
    // Proximite d'un titre avec ce qui a ete tape. Sans elle, l'ordre ne tenait
    // qu'au NOMBRE DE SOURCES : pour « solo leveling », « Solo Apocalypse » et
    // « After Becoming a Solo Player… » passaient devant « Solo Leveling:
    // Ragnarok », uniquement parce qu'ils existent sur plus de catalogues.
    // Le nombre de sources reste utile — il departage a pertinence egale.
    function scoreTitre(titre, q) {
        const mots = (t) => (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
            .replace(/[^a-z0-9]+/g, ' ').trim();
        const t = mots(titre), qn = mots(q);
        if (!qn) return 9;
        if (t === qn) return 0;
        if (normTitle(titre) === normTitle(q)) return 1;   // « one-piece » = « one piece »
        if (t.startsWith(qn + ' ')) return 2;
        if (t.startsWith(qn)) return 3;
        if (t.includes(' ' + qn + ' ') || t.endsWith(' ' + qn)) return 4;
        if (t.includes(qn)) return 5;
        // Tous les mots de la requete presents, mais disperses.
        const termes = qn.split(' ').filter(Boolean);
        if (termes.length > 1 && termes.every(x => t.includes(x))) return 6;
        return 7;
    }

    function mergeByTitle(groups, q = '') {
        const map = new Map();
        const alias = new Map();   // titre alternatif normalise -> cle principale
        const disabled = MH.disabledSources?.() || new Set();
        groups.forEach(g => {
            if (g.error || !g.items) return;
            if (disabled.has(g.source)) return;   // source désactivée : exclue (audit §9)
            const isNovel = MH.isNovelSource(g.source);
            g.items.forEach(m => {
                // Une meme oeuvre porte souvent deux noms selon la source :
                // « Solo Leveling » chez l'une, « Na Honjaman Level-Up » chez
                // l'autre. Elles arrivaient donc en DEUX cartes distinctes.
                // Les sources qui exposent un titre alternatif permettent de
                // les rapprocher : on enregistre l'alias, et la carte deja
                // creee le recupere.
                const direct = normTitle(m.title);
                const key = (map.has(direct) ? direct : alias.get(direct)) || direct;
                if (!key) return;
                for (const alt of [].concat(m.titleAlt || []).filter(Boolean)) {
                    const na = normTitle(alt);
                    if (na && na !== key && !map.has(na)) alias.set(na, key);
                }
                if (!map.has(key)) {
                    map.set(key, {
                        title: m.title, cover: m.cover || m.coverThumb || '',
                        status: m.status || null, year: m.year || null,
                        adult: false,   // contenu adulte (audit N20)
                        sources: [], inLibrary: false, libSource: null,
                        genres: [], langues: [], resume: '',
                    });
                }
                const w = map.get(key);
                if (!w.year && m.year) w.year = m.year;
                if (!w.resume && typeof m.description === 'string') w.resume = m.description;
                for (const g of [].concat(m.tags || m.genres || [])) {
                    const nom = typeof g === 'string' ? g : (g && (g.name || g.nom));
                    if (nom && !w.genres.some(x => F.cle(x) === F.cle(nom))) w.genres.push(nom);
                }
                for (const l of [].concat(m.langs || m.lang || [])) {
                    if (typeof l === 'string' && l && !w.langues.includes(l.toLowerCase())) w.langues.push(l.toLowerCase());
                }
                if (MH.isAdultManga?.(m, g.source)) w.adult = true;
                if (!w.cover && (m.cover || m.coverThumb)) w.cover = m.cover || m.coverThumb;
                if (!w.status && m.status) w.status = m.status;
                w.sources.push({ source: g.source, sourceName: g.sourceName, id: m.id, isNovel });
                if (favSet.has(String(m.id))) { w.inLibrary = true; w.libSource = { source: g.source, id: m.id }; }
            });
        });
        if (window.MHSens?.actif) return [...map.values()];   // déjà dans l'ordre du sens
        // Pertinence d'abord, nombre de sources ensuite, ordre d'apparition enfin.
        return [...map.values()]
            .map((w, i) => ({ w, s: scoreTitre(w.title, q), i }))
            .sort((a, b) => (a.s - b.s) || (b.w.sources.length - a.w.sources.length) || (a.i - b.i))
            .map(x => x.w);
    }

    const STATUS_LABEL = { ongoing: 'En cours', completed: 'Terminé', hiatus: 'En pause', cancelled: 'Annulé' };

    let dernierRendu = null;   // ROB-02 : pour re-rendre quand les favoris arrivent
    function renderResults(q, opts = {}) {
        dernierRendu = { q, opts };
        const out = document.getElementById('seResults');
        const sub = document.getElementById('seSub');
        // Filtrage par type (une œuvre matche si au moins une de ses sources correspond)
        let works = lastMerged.filter(w =>
            typeFilter === 'all' ? true :
            typeFilter === 'novel' ? w.sources.some(s => s.isNovel) : w.sources.some(s => !s.isNovel));
        // Audit AMEL-13 : 119 résultats sur 4 sources sans moyen d'affiner. Le
        // statut est la coupe la plus demandée (« que du terminé »), et il est
        // déjà porté par les résultats — il n'était simplement pas exploité.
        if (statutFiltre !== 'all') works = works.filter(w => w.status === statutFiltre);
        works = F.appliquer(works, filtres);
        // DEC-05 : œuvres écartées et genres masqués. Ce qui est déjà dans la
        // bibliothèque reste, et un genre qu'on inclut ne se masque pas.
        const M = window.MH?.masquage;
        if (M) works = works.filter(w => w.inLibrary
            || !w.sources.some(s => M.masque({ id: s.id, genres: w.genres }, s.source, { sauf: filtres.inclus })));
        const nManga = lastMerged.filter(w => w.sources.some(s => !s.isNovel)).length;
        const nNovel = lastMerged.filter(w => w.sources.some(s => s.isNovel)).length;
        // Audit BUG-16 : « Tout · 119 » avec « Mangas · 45 » et « Romans · 75 »
        // (= 120) donnait l'impression d'un compte faux. En réalité une œuvre
        // disponible À LA FOIS en manga et en roman est comptée des deux côtés —
        // ce sont des disponibilités, pas une partition. On l'explicite au lieu
        // de laisser l'utilisateur constater une addition qui ne tombe pas juste.
        const nBoth = lastMerged.filter(w =>
            w.sources.some(s => !s.isNovel) && w.sources.some(s => s.isNovel)).length;

        // Personne n'a répondu : ni compte, ni outils, un seul geste au milieu.
        const muettes = !opts.enCours && sourcesEnEchec.length > 0 && !groupesRecus.some(g => !g.error);

        let chips = '';
        if (nManga && nNovel) {
            const c = (val, label, count, title) =>
                `<button class="se-chip ${typeFilter === val ? 'on' : ''}" data-type="${val}"` +
                `${title ? ` title="${MH.esc(title)}"` : ''}` +
                ` aria-pressed="${typeFilter === val}">${label}${count != null ? ` · ${count}` : ''}</button>`;
            const note = nBoth
                ? `${nBoth} œuvre(s) à la fois en manga et en roman, comptée(s) dans les deux catégories`
                : '';
            chips = `<div class="se-types" role="group" aria-label="Type">${c('all', 'Tout', lastMerged.length)}` +
                    `${c('manga', 'Mangas', nManga, note)}${c('novel', 'Romans', nNovel, note)}</div>`;
        }

        // Audit AMEL-13 : puces de statut, construites a partir de ce que les
        // resultats contiennent reellement — proposer « Termine » quand aucun
        // resultat ne l'est serait un filtre qui ne rend jamais rien.
        const parStatut = {};
        lastMerged.forEach(w => { if (w.status) parStatut[w.status] = (parStatut[w.status] || 0) + 1; });
        const statuts = Object.keys(parStatut);
        if (statuts.length > 1) {
            const c = (val, label, n) =>
                `<button class="se-chip ${statutFiltre === val ? 'on' : ''}" data-statut="${val}" ` +
                `aria-pressed="${statutFiltre === val}">${label}${n != null ? ` · ${n}` : ''}</button>`;
            chips += '<div class="se-types" role="group" aria-label="Statut">' +
                statuts.map(st => c(st, STATUS_LABEL[st] || st, parStatut[st])).join('') + `</div>`;
        }
        if (chips) chips = `<div class="se-puces">${chips}</div>`;
        chips += panneauFiltres();
        if (window.MHRecherches && API.isLoggedIn() && !opts.enCours && !opts.sens && !opts.by && !muettes) {
            chips += `<button type="button" class="se-enreg" data-se-enregistrer title="Enregistrer cette recherche">${MH.icon('bookmark', 18)}<span>Enregistrer</span></button>`;
        }
        // UXD-47 : une seule rangée d'outils, au lieu de quatre avant les résultats.
        if (chips) chips = `<div class="se-outils">${chips}</div>`;

        // Audit AMEL-11 : une source en echec etait ignoree en silence, la
        // recherche paraissant seulement incomplete. On dit ce qui manque.
        // Une ligne suffit : neuf sources tombees, c'etait un ecran entier de
        // raisons et de boutons avant le premier resultat. Le detail s'ouvre
        // pour qui veut savoir lesquelles, et n'en relancer qu'une.
        const nEchec = sourcesEnEchec.length;
        const bandeauEchec = nEchec
            ? `<div class="se-fail" role="status">
                 <details class="se-fail-detail"${echecsOuverts ? ' open' : ''}>
                   <summary><strong>${nEchec === 1 ? `${MH.esc(sourcesEnEchec[0].nom)} n’a pas répondu` : `${nEchec} sources n’ont pas répondu`}</strong>
                     <span class="se-fail-suite">${works.length ? 'La liste est incomplète.' : ''}</span></summary>
                   <ul>${sourcesEnEchec.map(s => `<li><span><strong>${MH.esc(s.nom)}</strong>
                     <span title="${MH.esc(s.raison)}">${MH.esc(raisonCourte(s.raison))}</span></span></li>`).join('')}</ul>
                   <!-- Une source tombe surtout pour des raisons passageres :
                        delai depasse, 502, reseau coupe une seconde. Relancer
                        TOUTE la recherche pour une source sur quatre refait
                        attendre les trois qui avaient repondu. -->
                   <div class="se-fail-boutons">${sourcesEnEchec.filter(s => s.id).map(s => `
                    <button type="button" class="se-fail-retry" data-retry-src="${MH.esc(s.id)}"
                            data-retry-nom="${MH.esc(s.nom)}"${enRelance.has(s.id) ? ' disabled' : ''}>Réessayer ${MH.esc(s.nom)}</button>`).join('')}</div>
                 </details>
                 ${muettes ? '' : `<button type="button" class="btn btn-ghost btn-sm se-fail-tout"${enRelance.size ? ' disabled' : ''}>${enRelance.size ? 'Nouvel essai…' : 'Réessayer'}</button>`}
               </div>`
            : '';
        // Audit AMEL-10 : etat d'avancement, les resultats arrivant source par source.
        // Nommer ce qu'on attend. Une liste de noms vaut mieux qu'un compte :
        // « WeebCentral répond encore » dit s'il reste une chance de trouver
        // ce qu'on cherche, la ou « 1 source sur 4 » ne dit rien.
        const quiManque = (opts.attendues || []).map(n => MH.esc(n));
        const phraseAttente = quiManque.length === 0 ? 'D’autres sources répondent encore'
            : quiManque.length === 1 ? `<strong>${quiManque[0]}</strong> répond encore`
            : `<strong>${quiManque.slice(0, -1).join('</strong>, <strong>')}</strong>`
              + ` et <strong>${quiManque[quiManque.length - 1]}</strong> répondent encore`;
        const bandeauEnCours = opts.enCours
            ? `<div class="se-loading se-partiel"><div class="spinner-inline"></div> ${phraseAttente}…</div>`
            : opts.arretee ? `<div class="se-loading se-partiel" role="status">Recherche arrêtée avant la réponse de ${opts.arretee.map(n => `<strong>${MH.esc(n)}</strong>`).join(', ')}. <button type="button" class="btn btn-ghost btn-sm se-relancer">Relancer</button></div>` : '';

        sub.textContent = muettes ? '' : K.bilan(works.length, q, opts.by);
        if (!opts.enCours) MH.announce?.(`${works.length} résultat(s) pour ${q}`);   // audit A11Y-06
        if (!works.length) {
            // Une correction n'a de sens qu'une fois la recherche finie : la
            // proposer pendant qu'une source répond encore ferait renoncer
            // pour rien.
            const correction = opts.enCours || opts.arretee || opts.by ? null : corrigerRequete(q);
            const filtresPoses = typeFilter !== 'all' || statutFiltre !== 'all' || F.actifs(filtres) > 0;
            const htmlCorr = correction
                ? `<div class="se-corr">Voulais-tu dire
                       <button type="button" class="se-corr-btn" data-corr="${MH.esc(correction)}">${MH.esc(correction)}</button> ?
                   </div>`
                : '';
            MH.contenuPret?.('recherche');
            out.innerHTML = chips + (muettes ? '' : bandeauEchec) + bandeauEnCours
                + (opts.enCours || opts.arretee ? '' : `<div class="se-empty"></div>${htmlCorr}`) + (muettes ? bandeauEchec : '');
            // DS-07 : la sortie, à côté de la phrase qui l'explique.
            // Sans réseau, aucune source n'a cherché : « Aucun résultat » accusait le titre.
            const coupe = navigator.onLine === false, dit = filtresPoses || muettes ? null : K.rien(q, opts.by, opts.aucuneSource);
            MH.poserEtatVide(out.querySelector('.se-empty'), coupe ? {
                signe: ['黙', 285], titre: 'Pas de réseau', texte: 'La recherche demande une connexion. Tes chapitres téléchargés se lisent sans.',
                actions: [{ libelle: 'Réessayer', onClick: () => run(q) }, { libelle: 'Mes téléchargements', href: 'downloads.html' }],
            } : {
                signe: muettes ? ['黙', 285] : ['探', 252],
                titre: dit ? dit[0] : muettes ? 'Aucune source n’a répondu' : 'Aucun résultat',
                texte: dit ? dit[1] : muettes ? 'Impossible de dire si ce titre existe. Réessaie dans un instant, ou regarde l’état de tes sources.'
                    : filtresPoses ? 'Rien ne correspond avec ces filtres.' : opts.sens ? 'Raconte l’histoire autrement, avec d’autres mots.' : 'Essaie un autre titre, le titre original, ou une autre source.',
                actions: filtresPoses && !muettes ? [{ libelle: 'Retirer les filtres', onClick: () => { typeFilter = 'all'; statutFiltre = 'all'; filtres = F.vide(); majAdresse(); renderResults(q, opts); } }] : [...(muettes ? [{ libelle: 'Réessayer', onClick: () => run(q) }] : []), { libelle: 'Voir mes sources', href: 'sources.html' }],
            });
        } else {
            const une = opts.sens || (opts.by && opts.by !== 'title' && works.length > 1) ? null : leMeilleur(works, q, opts.enCours);
            out.innerHTML = chips + bandeauEchec + (une ? carteMeilleur(une) : '')
                + `<div class="se-grid">${(une ? works.slice(1) : works).map(renderWorkCard).join('')}</div>` + bandeauEnCours;
            if (une) brancherMeilleur(out.querySelector('.se-meilleur'), une, q, opts);
            if (une) poserReprises();
        }

        out.querySelector('.se-relancer')?.addEventListener('click', () => run(q));
        out.querySelectorAll('.se-fail-retry').forEach(b => b.addEventListener('click', async () => {
            const id = b.dataset.retrySrc;
            const nom = b.dataset.retryNom || id;
            const my = reqSeq;                       // la recherche en cours, pas une autre
            b.disabled = true;
            b.textContent = `${nom}…`;
            enRelance.add(id);
            try {
                const r = await API.mangas.searchFor(id, { q, limit: 36, by: opts.by });
                if (my !== reqSeq) return;           // une nouvelle recherche a pris la main
                K.noter(r.livre);
                enRelance.delete(id);
                groupesRecus = groupesRecus.filter(g => g.source !== id);
                groupesRecus.push({ source: id, sourceName: nom, items: r.results || [] });
                sourcesEnEchec = sourcesEnEchec.filter(x => x.id !== id);
                lastMerged = mergeByTitle(groupesRecus, opts.by && opts.by !== 'title' ? '' : q);
                MH.announce?.(`${nom} a répondu`);
                renderResults(q, opts);
            } catch (e) {
                if (my !== reqSeq) return;
                enRelance.delete(id);
                // On REMPLACE la raison : « 502 » puis « délai dépassé » en dit
                // plus que deux fois la première.
                const ligne = sourcesEnEchec.find(x => x.id === id);
                if (ligne) ligne.raison = e.message || 'indisponible';
                renderResults(q, opts);
            }
        }));

        out.querySelector('.se-fail-detail')?.addEventListener('toggle', (e) => { echecsOuverts = e.currentTarget.open; });
        out.querySelector('.se-fail-tout')?.addEventListener('click', (e) => {
            e.currentTarget.disabled = true;
            e.currentTarget.textContent = 'Nouvel essai…';
            out.querySelectorAll('.se-fail-retry').forEach(b => b.click());
        });

        out.querySelector('.se-corr-btn')?.addEventListener('click', (e) => {
            const t = e.currentTarget.dataset.corr;
            const champ = document.getElementById('seInput');
            if (champ) champ.value = t;
            run(t);
        });

        out.querySelector('[data-se-enregistrer]')?.addEventListener('click', () => enregistrerRecherche(q));
        brancherFiltres(out, q, opts);
        out.querySelectorAll('.se-chip[data-type]').forEach(b => b.addEventListener('click', () => {
            typeFilter = b.dataset.type; renderResults(q, opts);
            out.querySelector(`[data-type="${typeFilter}"]`)?.focus();
        }));
        out.querySelectorAll('.se-chip[data-statut]').forEach(b => b.addEventListener('click', () => {
            statutFiltre = statutFiltre === b.dataset.statut ? 'all' : b.dataset.statut;
            renderResults(q, opts);
            out.querySelector(`[data-statut="${CSS.escape(b.dataset.statut)}"]`)?.focus();
        }));
        // Navigation : clic sur une puce de source → cette source ; sinon → source principale.
        out.querySelectorAll('.se-card[data-href]').forEach(card => card.addEventListener('click', async (e) => {
            const plus = e.target.closest('.se-src-plus');
            if (plus) {
                const w = works.find((x) => x.sources[0].id === plus.dataset.id && x.sources[0].source === plus.dataset.source);
                choisirSource(plus, w, (href) => ouvrirOeuvre(href, card.dataset.nsfw));
                return;
            }
            const chip = e.target.closest('.se-src-chip');
            const href = chip ? chip.dataset.href : card.dataset.href;
            if (!href) return;
            // Ouvrir dans un nouvel onglet (Ctrl, Maj, clic du milieu) reste au
            // navigateur : c'est ce que les vrais liens rendent possible.
            if (!card.dataset.nsfw && (e.ctrlKey || e.metaKey || e.shiftKey || e.button > 0)) return;
            e.preventDefault();
            ouvrirOeuvre(href, card.dataset.nsfw);
        }));
    }
    async function ouvrirOeuvre(href, adulte) {
        // Confirmation contenu adulte (audit N20)
        if (adulte && !MH.nsfwAllowed?.()) {
            const ok = await MH.confirm('Cette œuvre est classée contenu adulte (+18). L\'ouvrir quand même ?',
                { okText: 'Ouvrir', danger: true, title: 'Contenu adulte' });
            if (!ok) return;
        }
        window.location.href = href;
    }
    /** Présente sur plusieurs sources : on choisit laquelle ouvrir. */
    async function choisirSource(bouton, w, ouvrir) {
        try { if (!MH.menuContexte) await MH.charger('assets/js/menu-contexte.js'); } catch (e) { MH.toastErreur(e); return; }
        const r = bouton.getBoundingClientRect();
        MH.menuContexte({ x: r.left, y: r.bottom + 6, declencheur: bouton, titre: 'Ouvrir sur',
            entrees: w.sources.map((s) => ({ ico: s.isNovel ? 'book' : 'catalogue', libelle: s.sourceName || s.source, act: () => ouvrir(serieHref(s.source, s.id)) })) });
    }

    // ── UXD-106 : le meilleur résultat, en grand ──
    // Si le titre est bien celui qu'on a tapé, ou commence par lui, et s'il y a
    // de quoi choisir derrière : à deux, la grille suffit. Seul au
    // bout de la recherche, il est montré en grand quoi qu'il en soit : une
    // vignette perdue sur une page vide ne disait rien de l'œuvre.
    function leMeilleur(works, q, enCours) {
        const w = works[0];
        if (w.adult && !MH.nsfwAllowed?.()) return null;
        if (works.length < 3) return works.length === 1 && !enCours ? w : null;   // pendant l'attente, il peut en venir d'autres
        return scoreTitre(w.title, q) < 4 ? w : null;
    }
    /** Une série commencée : « Chap. 9 » dans la rangée, « Reprendre » sur le meilleur résultat. */
    function poserReprises() {
        const enCoursDe = (el) => {
            const a = avancees[el.dataset.id];
            return a?.chapterId && (!a.source || !el.dataset.source || a.source === el.dataset.source) ? a : null;
        };
        const ou = (a, source) => `${MH.unitLabel(source, { short: true })} ${MH.chapNum(a.chapter)}`;
        document.querySelectorAll('.se-local-item').forEach((el) => {
            const a = enCoursDe(el);
            if (a && !el.querySelector('small')) el.querySelector('span').insertAdjacentHTML('beforeend', MH.html`<small>${ou(a, el.dataset.source)}</small>`.toString());
        });
        const el = document.querySelector('.se-meilleur'), a = el && enCoursDe(el);
        if (!a || el.querySelector('[data-se-reprendre]')) return;
        const fiche = el.querySelector('.btn-primary');
        fiche.className = 'btn btn-ghost';
        fiche.insertAdjacentHTML('beforebegin', MH.html`<a class="btn btn-primary" data-se-reprendre href="${MH.readerHref(el.dataset.id, a.chapterId, el.dataset.source)}">${MH.brut(MH.icon('play', 18))}<span>Reprendre</span><small>${ou(a, el.dataset.source)}</small></a>`.toString());
    }
    const principale = (w) => (w.libSource && w.sources.find((s) => s.source === w.libSource.source && s.id === w.libSource.id)) || w.sources[0];
    const SOURCES_VUES = 4;
    function carteMeilleur(w) {
        const p = principale(w), img = MH.brut(MH.cover(w.cover, MH.placeholderCover(p.id)));
        const faits = [w.year, w.status && STATUS_LABEL[w.status], ...w.genres.slice(0, 3).map(window.MHGenres.nom)].filter(Boolean).join(' · ');
        const suite = w.sources.length - SOURCES_VUES;
        return MH.html`<article class="se-meilleur affiche" data-id="${p.id}" data-source="${p.source}" aria-label="Meilleur résultat">
            <span class="decor" aria-hidden="true"><img src="${img}" alt="" data-repli="${MH.placeholderCover(p.id)}"></span>
            <a class="se-m-couv" href="${serieHref(p.source, p.id)}" tabindex="-1" aria-hidden="true"><img src="${img}" alt="" data-repli="${MH.placeholderCover(p.id)}"></a>
            <div class="se-m-dit"><h2>${w.title || p.id}</h2>
                ${faits ? MH.html`<p class="se-m-faits">${faits}</p>` : ''}
                ${w.resume ? MH.html`<p class="se-m-resume" lang="">${w.resume.slice(0, 400)}</p>` : ''}</div>
            <div class="se-m-gestes"><a class="btn btn-primary" href="${serieHref(p.source, p.id)}">Ouvrir la fiche</a>
                ${w.inLibrary ? MH.html`<span class="se-m-suivie">${MH.brut(MH.icon('check', 18))}<span>Dans ta bibliothèque</span></span>`
                    : API.isLoggedIn() ? MH.html`<button type="button" class="btn btn-ghost" data-se-suivre>Suivre</button>` : ''}</div>
            <ul class="se-m-sources" aria-label="Sources">${w.sources.slice(0, SOURCES_VUES).map((s) => MH.html`<li><a href="${serieHref(s.source, s.id)}">${s.sourceName || s.source}</a></li>`)}
                ${suite > 0 ? MH.html`<li><button type="button" data-se-autres>${suite > 1 ? `${suite} autres sources` : '1 autre source'}</button></li>` : ''}</ul>
        </article>`.toString();
    }
    function brancherMeilleur(el, w, q, opts) {
        window.MHCouleur?.teinter(el, el.querySelector('.decor img'));
        const p = principale(w);
        // Déjà montrée en grand : la rangée du dessus n'a pas à la répéter.
        const local = document.getElementById('seLocal');
        if (w.inLibrary && local && !local.hidden) {
            local.querySelector(`[data-id="${CSS.escape(String(p.id))}"]`)?.remove();
            local.hidden = !local.querySelector('.se-local-item');
        }
        el.querySelector('[data-se-autres]')?.addEventListener('click', (e) => choisirSource(e.currentTarget, w, (href) => ouvrirOeuvre(href, w.adult)));
        el.querySelector('[data-se-suivre]')?.addEventListener('click', async (e) => {
            const b = e.currentTarget;
            b.disabled = true;
            try {
                await API.me.addFavorite(p.id, { title: w.title, cover: w.cover || null, source: p.source });
                favSet.add(String(p.id));
                w.inLibrary = true; w.libSource = { source: p.source, id: p.id };
                if (!MH.signalerDoublonAjout?.(w.title, p.source, p.id)) MH.toast('Ajouté à ta bibliothèque');
                if (dernierRendu?.q !== q) return;
                renderResults(q, dernierRendu.opts || opts);
                document.querySelector('.se-meilleur .btn-primary')?.focus();
            } catch (err) { b.disabled = false; MH.toastErreur(err); }
        });
    }

    // ── DEC-02 : le panneau des filtres avancés ──
    const MAX_GENRES = 30;
    function panneauFiltres() {
        const o = F.options(lastMerged);
        if (!o.genres.length && !o.langues.length && o.sources.length < 2 && o.anMin == null) return '';
        const n = F.actifs(filtres);
        const genre = (g) => {
            const etat = filtres.inclus.includes(g.cle) ? 'inclus' : filtres.exclus.includes(g.cle) ? 'exclu' : '';
            const signe = etat === 'inclus' ? '+ ' : etat === 'exclu' ? '− ' : '';
            const dit = etat === 'inclus' ? ' : gardé' : etat === 'exclu' ? ' : écarté' : '';
            return `<button type="button" class="se-chip se-genre${etat ? ' ' + etat : ''}" data-genre="${MH.esc(g.cle)}">${signe}${MH.esc(window.MHGenres.nom(g.nom))} · ${g.n}${dit ? `<span class="a11y-invisible">${dit}</span>` : ''}</button>`;
        };
        // Un genre choisi reste visible même s'il n'est pas dans les plus courants.
        const genres = o.genres.filter((g, i) => i < MAX_GENRES || filtres.inclus.includes(g.cle) || filtres.exclus.includes(g.cle));
        const bascule = (attr, val, nom, on, compte) => `<button type="button" class="se-chip${on ? ' on' : ''}" ${attr}="${MH.esc(val)}"
            aria-pressed="${on}">${MH.esc(nom)} · ${compte}</button>`;
        return `<details class="se-filtres" id="seFiltres"${panneauOuvert ? ' open' : ''}>
            <summary>Filtres${n ? ` <span class="se-filtres-n">${n}</span>` : ''}</summary>
            ${genres.length ? `<fieldset class="se-filtre"><legend>Genres <span class="se-filtre-aide">un appui garde, deux appuis écartent</span></legend>
                <div class="se-types">${genres.map(genre).join('')}</div></fieldset>` : ''}
            ${o.anMin != null ? `<fieldset class="se-filtre"><legend>Années</legend>
                <div class="se-annees">
                    <label>De <input type="number" id="seAnMin" inputmode="numeric" min="1900" max="2100" placeholder="${o.anMin}" value="${filtres.anMin ?? ''}"></label>
                    <label>à <input type="number" id="seAnMax" inputmode="numeric" min="1900" max="2100" placeholder="${o.anMax}" value="${filtres.anMax ?? ''}"></label>
                </div></fieldset>` : ''}
            ${o.langues.length > 1 ? `<fieldset class="se-filtre"><legend>Langues</legend>
                <div class="se-types">${o.langues.map(l => bascule('data-langue', l.id, l.nom, filtres.langues.includes(l.id), l.n)).join('')}</div></fieldset>` : ''}
            ${o.sources.length > 1 ? `<fieldset class="se-filtre"><legend>Sources</legend>
                <div class="se-types">${o.sources.map(x => bascule('data-source', x.id, x.nom, filtres.sources.includes(x.id), x.n)).join('')}</div></fieldset>` : ''}
            ${n ? '<button type="button" class="btn btn-ghost btn-sm" id="seFiltresRaz">Effacer ces filtres</button>' : ''}
        </details>`;
    }
    function majAdresse() {
        const u = new URL(location.href);
        F.ecrire(u.searchParams, filtres);
        history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    }
    function brancherFiltres(out, q, opts) {
        const panneau = out.querySelector('#seFiltres');
        if (!panneau) return;
        panneau.addEventListener('toggle', () => { panneauOuvert = panneau.open; });
        // Le panneau est redessiné : le focus revient sur le contrôle touché.
        const changer = (selecteur) => {
            majAdresse();
            renderResults(q, opts);
            if (selecteur) out.querySelector(selecteur)?.focus();
        };
        panneau.querySelectorAll('[data-genre]').forEach(b => b.addEventListener('click', () => {
            F.basculerGenre(filtres, b.dataset.genre);
            changer(`[data-genre="${CSS.escape(b.dataset.genre)}"]`);
        }));
        const bascule = (attr, champ) => panneau.querySelectorAll(`[${attr}]`).forEach(b => b.addEventListener('click', () => {
            const v = b.getAttribute(attr);
            filtres[champ] = filtres[champ].includes(v) ? filtres[champ].filter(x => x !== v) : [...filtres[champ], v];
            changer(`[${attr}="${CSS.escape(v)}"]`);
        }));
        bascule('data-langue', 'langues');
        bascule('data-source', 'sources');
        for (const [id, champ] of [['seAnMin', 'anMin'], ['seAnMax', 'anMax']]) {
            panneau.querySelector('#' + id)?.addEventListener('change', (e) => {
                const v = parseInt(e.target.value, 10);
                filtres[champ] = v >= 1900 && v <= 2100 ? v : null;
                changer('#' + id);
            });
        }
        panneau.querySelector('#seFiltresRaz')?.addEventListener('click', () => {
            filtres = F.vide();
            changer('#seFiltres summary');
        });
    }

    function serieHref(source, id) {
        return `serie.html?id=${encodeURIComponent(id)}&source=${encodeURIComponent(source || '')}`;
    }

    function renderWorkCard(w) {
        // Source principale : celle en bibliothèque si dispo, sinon la première.
        const primary = principale(w);
        const primaryHref = serieHref(primary.source, primary.id);
        // UXD-47 : le statut est écrit sous le titre et les sources sont nommées
        // dessous ; les répéter sur l'image cachait la couverture.
        const lib = w.inLibrary ? `<div class="se-lib-badge">Chez toi</div>` : '';
        const meta = [w.year, w.status && STATUS_LABEL[w.status]].filter(Boolean).join(' · ');
        // Une source : son nom. Plusieurs : leur nombre, et le choix au clic.
        const s = w.sources[0];
        const srcChips = w.sources.length > 1
            ? `<button type="button" class="se-src-plus" aria-haspopup="menu" data-id="${MH.esc(s.id)}" data-source="${MH.esc(s.source)}">${w.sources.length} sources</button>`
            : `<a class="se-src-chip" href="${serieHref(s.source, s.id)}" data-href="${serieHref(s.source, s.id)}">${MH.esc(s.sourceName || s.source)}</a>`;
        const nsfw = w.adult && !MH.nsfwAllowed?.() ? ' data-nsfw="1"' : '';
        return `
        <div class="se-card" data-href="${primaryHref}"${nsfw}>
            <div class="se-cover">
                <img src="${MH.cover(w.cover, MH.placeholderCover(primary.id))}" alt="${MH.esc(w.title || '')}" loading="lazy" data-repli="${MH.placeholderCover(primary.id)}">
                ${lib}
            </div>
            <div class="se-title"><a class="se-card-lien" href="${primaryHref}">${MH.esc(w.title || primary.id)}</a></div>
            ${meta ? `<div class="se-meta">${MH.esc(meta)}</div>` : ''}
            <div class="se-sources">${srcChips}</div>
        </div>`;
    }
})();
