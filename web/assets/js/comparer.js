// ============================================================
// comparer.js — le même chapitre chez deux sources, côte à côte
// ------------------------------------------------------------
// Deux équipes de traduction ne rendent pas la même réplique de la même
// façon, et l'une des deux a parfois sauté une bulle ou une page. Jusqu'ici,
// comparer voulait dire deux onglets et des allers-retours. Cette page ouvre
// le chapitre de la source courante à gauche, le même chapitre chez une autre
// source à droite, et fait défiler les deux ensemble.
//
// ── Retrouver la série et le chapitre ailleurs ──────────────
// La série : même rapprochement que « Disponible ailleurs » sur la fiche
// (AMEL-102), un titre normalisé identique. Le chapitre : même NUMÉRO. Les
// identifiants ne se correspondent jamais d'une source à l'autre.
//
// ── Défilement synchronisé ──────────────────────────────────
// Proportionnel, pas au pixel : les deux sources n'ont ni le même nombre de
// pages (crédits, pages de recrutement) ni la même hauteur d'image. À 40 %
// du chapitre à gauche, la droite est à 40 % du sien.
(function () {
    'use strict';

    const norm = (t) => (t || '').toLowerCase().normalize('NFD')
        .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');

    /** Le chapitre de même numéro dans une autre liste, ou null. */
    function chapitreEquivalent(chapitres, numero) {
        const n = parseFloat(numero);
        if (!Number.isFinite(n)) return null;
        return (chapitres || []).find(c => parseFloat(c.chapter) === n) || null;
    }

    /** Position proportionnelle d'une colonne à l'autre (0 → 0, fin → fin). */
    function positionCorrespondante(scrollTop, hauteurA, vueA, hauteurB, vueB) {
        const courseA = hauteurA - vueA, courseB = hauteurB - vueB;
        if (courseA <= 0 || courseB <= 0) return 0;
        return Math.round((scrollTop / courseA) * courseB);
    }

    /**
     * LEC-21 : la largeur habituelle des planches d'un chapitre, en pixels. La
     * médiane, sans les doubles pages : toujours plus larges, elles feraient
     * croire à une meilleure image.
     * @param {{ l: number, h: number }[]} tailles
     */
    function definition(tailles) {
        const vues = tailles.filter((t) => t.l > 0), seules = vues.filter((t) => t.h >= t.l);
        const l = (seules.length ? seules : vues).map((t) => t.l).sort((a, b) => a - b);
        return l.length ? l[Math.floor((l.length - 1) / 2)] : 0;
    }
    /** En dessous de 15 % d'écart, l'œil ne voit pas la différence. */
    const plusNette = (a, b) => a > 0 && b > 0 && a >= b * 1.15;

    window.MH = window.MH || {};
    window.MH.comparer = { norm, chapitreEquivalent, positionCorrespondante, definition, plusNette };
    if (typeof document === 'undefined' || !document.getElementById?.('cmpRoot')) return;

    const params = new URLSearchParams(location.search);
    const mangaId = params.get('manga'), chapterId = params.get('chapter'), sourceA = params.get('source');
    const $ = (id) => document.getElementById(id);

    // UXD-90 : une source garde sa couleur, la même que sur la page Sources.
    const lettre = (nom) => MH.html`<i class="source-icon" style="--source-h:${window.MHSourceActuelle.teinte(nom)}" aria-hidden="true">${(nom || '?')[0].toUpperCase()}</i>`;
    const combien = (n) => `${n} page${n > 1 ? 's' : ''}`;
    const enPixels = (l) => (l ? `${MH.nombre(l)} px` : '');
    const chez = { cmpA: null, cmpB: null };   // { nom, pages, def } une fois la colonne remplie
    const taille = (img) => ({ l: img.naturalWidth, h: img.naturalHeight });
    /** La définition se lit sur les planches déjà arrivées dans la colonne. */
    function jauger(el) {
        if (!chez[el.id]) return;
        const def = definition([...el.querySelectorAll('.cmp-page')].map(taille));
        if (def === chez[el.id].def) return;
        chez[el.id].def = def;
        accorder();
    }

    function colonne(el, /** @type {any} */ { nom, pages, vide }) {
        chez[el.id] = vide ? null : { nom, pages: pages.length };
        if (!vide && !pages.length) vide = { icone: 'fileText', titre: `${nom} ne donne aucune page pour ce chapitre.` };
        if (vide) MH.poserEtatVide(el, { densite: 'compact', ...vide });
        else {
            el.innerHTML = MH.html`<div class="cmp-tete">${lettre(nom)}<strong>${nom}</strong><span class="cmp-nombre"></span><span class="cmp-nette"></span><span class="cmp-def"></span><span class="cmp-ou" aria-hidden="true"></span></div>
                ${pages.map((p, i) => MH.html`<img class="cmp-page" loading="lazy" decoding="async" alt="Page ${i + 1}" src="${MH.proxify(p.url)}">`)}`;
            situer(el);
        }
        accorder();
    }

    /** Laquelle des deux a des pages en plus : c'est souvent ce qu'on cherche. */
    function accorder() {
        for (const [id, autre] of [['cmpA', 'cmpB'], ['cmpB', 'cmpA']]) {
            const n = $(id).querySelector('.cmp-nombre');
            if (!n) continue;
            const plus = chez[autre] ? chez[id].pages - chez[autre].pages : 0;
            n.textContent = combien(chez[id].pages) + (plus > 0 ? `, ${plus} de plus` : '');
            $(id).querySelector('.cmp-def').textContent = enPixels(chez[id].def);
            $(id).querySelector('.cmp-nette').textContent = plusNette(chez[id].def, chez[autre]?.def) ? 'Plus nette' : '';
        }
        // Au téléphone, une seule colonne tient : on passe de l'une à l'autre
        // d'un toucher, au même endroit du chapitre.
        const voir = $('cmpVoir'), vue = $('cmpRoot').dataset.vue || 'cmpA';
        voir.hidden = !chez.cmpA;
        voir.innerHTML = MH.html`${['cmpA', 'cmpB'].map((id) => MH.html`<button type="button" data-voir="${id}" aria-pressed="${id === vue}" aria-controls="${id}">
            <b>${chez[id]?.nom || (id === 'cmpB' && choisie?.nom) || 'Autre source'}</b><small>${chez[id] ? [combien(chez[id].pages), enPixels(chez[id].def)].filter(Boolean).join(' · ') : ' '}</small></button>`)}`;
    }
    function montrer(id) {
        $('cmpRoot').dataset.vue = id;
        document.querySelectorAll('[data-voir]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.voir === id)));
    }

    /** « 3 / 22 » : la page qu'on a sous les yeux, dans chaque colonne. */
    function situer(el) {
        const ou = el.querySelector('.cmp-ou'), pages = el.querySelectorAll('.cmp-page');
        if (!ou || !pages.length) return;
        const milieu = el.scrollTop + el.clientHeight / 2;
        let n = 1;
        pages.forEach((p, i) => { if (p.offsetTop <= milieu) n = i + 1; });
        ou.textContent = `${n} / ${pages.length}`;
    }

    async function sourcesAvecLaSerie(titre) {
        let sources = [];
        try { sources = (await API.sources.list()) || []; } catch (e) { return []; }
        const candidates = sources.filter(s => s.id !== sourceA
            && !MH.isNovelSource?.(s.id)
            && (MH.isSourceEnabled ? MH.isSourceEnabled(s.id) : true)
            && (s.capabilities || []).includes('search'));
        const cible = norm(titre);
        const trouves = [];
        await Promise.all(candidates.map(async (s) => {
            try {
                const r = await API.mangas.searchFor(s.id, { q: titre, limit: 6 });
                const m = (r.results || []).find(x => norm(x.title) === cible);
                if (m) trouves.push({ source: s.id, nom: s.name || s.id, id: m.id, titre: m.title, cover: m.coverThumb || m.cover });
            } catch (e) { /* source muette : simplement pas proposée */ }
        }));
        return trouves.sort((a, b) => a.nom.localeCompare(b.nom));
    }

    /**
     * La page entière n'a pas pu démarrer.
     *
     * Les deux pannes de démarrage — adresse incomplète, chapitre
     * illisible — écrivaient leur message dans la colonne A et
     * rendaient la main. La colonne B restait alors un panneau gris de
     * 123 px, vide, sans un mot : mesuré dans le navigateur. Le lecteur
     * voit une comparaison à moitié chargée là où il n'y a rien à
     * comparer du tout.
     *
     * Quand c'est la PAGE qui échoue, le message appartient à la page :
     * il se dit une fois, sur toute la largeur, et la seconde colonne
     * s'efface. Une panne par colonne — « cette source ne propose pas ce
     * chapitre » — reste dans sa colonne, elle : là, l'autre a du contenu.
     */
    function panneDePage(message, erreur) {
        // ROB-03 : le sélecteur gardait « Recherche des autres sources… »
        // alors que plus rien ne cherchait.
        const sel = $('cmpSourceB');
        if (sel) { sel.disabled = true; sel.innerHTML = '<option>Aucune comparaison possible</option>'; }
        document.querySelector('.cmp-reglages').hidden = !erreur;
        $('cmpRoot').classList.toggle('cmp--vide', !erreur);
        $('cmpB').hidden = true;
        document.querySelector('.cmp-colonnes')?.classList.add('cmp-colonnes--seule');
        if (erreur) MH.poserEtatErreur('cmpA', erreur, { source: sourceA, onRetry: () => location.reload() });
        else MH.poserEtatVide('cmpA', { signe: ['比', 278], titre: message, texte: 'Ouvre un chapitre, puis Réglages › Comparer avec une autre source.', actions: [{ libelle: 'Ouvrir ma bibliothèque', href: 'bibliotheque.html' }] });
    }

    // PAGE-17 : la série suivie passe à la source de droite, avec tout ce qui
    // s'y rattache. La migration se défait : on le propose aussitôt.
    let choisie = null;
    async function adopter() {
        const c = choisie, bouton = $('cmpAdopter');
        if (!c || !await MH.confirm(`Suivre cette série sur ${c.nom} ?`, { okText: 'Adopter',
            message: 'Ta position, tes chapitres lus, ton statut, tes listes et tes notes passent sur cette source. Tu pourras annuler.' })) return;
        bouton.disabled = true;
        let r;
        try {
            r = await API.migrate.lancer({ de: { source: sourceA, mangaId }, vers: { source: c.source, mangaId: c.id, titre: c.titre, cover: c.cover },
                conserver: ['favori', 'progression', 'chapitres_lus', 'notes', 'notation', 'signets'] });
        } catch (e) { bouton.disabled = false; MH.toastErreur(e, { onRetry: adopter }); return; }
        bouton.hidden = true;
        const absents = (r.chapitresAbsents || []).length;
        MH.bandeau(`La série est suivie sur ${c.nom}.${absents ? ` ${absents} chapitre(s) lu(s) introuvable(s) là-bas.` : ''}`, { action: 'Annuler', duree: 15000, onAction: async () => {
            try { await API.migrate.annuler(r.id); MH.toast('Migration annulée — tout est revenu à sa place'); bouton.hidden = false; bouton.disabled = false; }
            catch (e) { MH.toastErreur(e); }
        } });
    }

    let numero = null, suivie = false, autresSources = 0;
    async function chargerB(choix) {
        const el = $('cmpB');
        choisie = choix;
        $('cmpAdopter').hidden = !suivie;
        chez.cmpB = null;
        el.innerHTML = '<p class="a11y-invisible" role="status">Chargement…</p><div class="skeleton cmp-page"></div>';
        accorder();
        try {
            const chaps = await API.mangas.chaptersFor(choix.source, choix.id, { lang: window.Storage?.getPref('readingLang') || 'fr,en' });
            const chap = chapitreEquivalent(chaps.results || [], numero);
            if (!chap) { colonne(el, { vide: { icone: 'book', titre: `${choix.nom} ne propose pas le chapitre ${numero}.`, texte: autresSources > 1 ? 'Choisis une autre source en haut de la page.' : '' } }); return; }
            const p = await API.mangas.pagesFor(choix.source, chap.id);
            colonne(el, { nom: choix.nom, pages: p.pages || [] });
            el.scrollTop = positionCorrespondante($('cmpA').scrollTop, $('cmpA').scrollHeight, $('cmpA').clientHeight, el.scrollHeight, el.clientHeight);
        } catch (e) {
            MH.poserEtatErreur(el, e, { source: choix.nom, onRetry: () => chargerB(choix) });
        }
    }

    /** Trois planches du milieu du chapitre : ni la couverture, ni la page de crédits. */
    async function mesurer(choix) {
        const chaps = await API.mangas.chaptersFor(choix.source, choix.id, { lang: window.Storage?.getPref('readingLang') || 'fr,en' });
        const chap = chapitreEquivalent(chaps.results || [], numero);
        if (!chap) return 0;
        const { pages = [] } = await API.mangas.pagesFor(choix.source, chap.id);
        const depart = Math.max(0, Math.floor(pages.length / 2) - 1);
        return definition(await Promise.all(pages.slice(depart, depart + 3).map((p) => new Promise((ok) => {
            const img = new Image(), finir = () => { clearTimeout(attente); ok(taille(img)); };
            const attente = setTimeout(finir, 15000);
            img.onload = img.onerror = finir;
            img.src = MH.proxify(p.url);
        }))));
    }

    /**
     * LEC-21 : mesurer le chapitre chez chaque source, et mettre la plus nette
     * à droite. À la demande seulement : c'est quelques images par source.
     */
    async function chercherPlusNette(autres) {
        const bouton = $('cmpNette'), texte = bouton.querySelector('span'), select = $('cmpSourceB');
        bouton.disabled = true;
        let faites = 0;
        const dire = () => { texte.textContent = `Mesure ${faites} sur ${autres.length}`; };
        dire();
        const defs = await Promise.all(autres.map((a) => mesurer(a).catch(() => -1).then((d) => { faites++; dire(); return d; })));
        bouton.disabled = false; texte.textContent = 'Trouver la plus nette';
        defs.forEach((d, i) => { select.options[i].textContent = d > 0 ? `${autres[i].nom}, ${enPixels(d)}` : `${autres[i].nom}, ${d < 0 ? 'sans réponse' : 'pas ce chapitre'}`; });
        const rang = defs.indexOf(Math.max(...defs)), meilleure = defs[rang], ici = chez.cmpA?.def || 0;
        if (meilleure <= 0) { MH.toast('Aucune autre source ne donne ce chapitre'); return; }
        if (select.value !== String(rang)) { select.value = String(rang); chargerB(autres[rang]); }
        montrer('cmpB');
        MH.toast(plusNette(meilleure, ici) ? `La plus nette : ${autres[rang].nom}, ${enPixels(meilleure)} de large contre ${enPixels(ici)} ici`
            : `Ta source est déjà parmi les plus nettes${ici ? ` : ${enPixels(ici)} de large` : ''}`);
    }

    function synchroniser() {
        const a = $('cmpA'), b = $('cmpB');
        let meneur = null, relache = null;
        const suivre = (de, vers) => () => {
            situer(de);
            if (!$('cmpSync').checked) return;
            if (meneur && meneur !== de) return;   // l'autre colonne bouge parce qu'on la pousse
            meneur = de;
            vers.scrollTop = positionCorrespondante(de.scrollTop, de.scrollHeight, de.clientHeight, vers.scrollHeight, vers.clientHeight);
            clearTimeout(relache);
            relache = setTimeout(() => { meneur = null; }, 120);
        };
        a.addEventListener('scroll', suivre(a, b), { passive: true });
        b.addEventListener('scroll', suivre(b, a), { passive: true });
        // Les pages prennent leur hauteur en arrivant : « 1 / 5 » se recompte.
        [a, b].forEach((el) => el.addEventListener('load', () => { situer(el); jauger(el); }, true));
        $('cmpVoir').addEventListener('click', (e) => { const x = e.target.closest('[data-voir]'); if (x) montrer(x.dataset.voir); });
    }

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage?.('');
        $('cmpRetour').href = MH.readerHref(mangaId, chapterId, sourceA);
        if (!mangaId || !chapterId || !sourceA) {
            panneDePage('Choisis d’abord un chapitre');
            return;
        }
        synchroniser();
        const placer = () => { const r = $('cmpRoot'); r.style.setProperty('--cmp-haut', `${Math.round(r.getBoundingClientRect().top + window.scrollY)}px`); };
        placer();
        window.addEventListener('resize', placer);
        let manga, chaps, pages;
        try {
            [manga, chaps, pages] = await Promise.all([
                API.mangas.getFrom(sourceA, mangaId),
                API.mangas.chaptersFor(sourceA, mangaId, { lang: window.Storage?.getPref('readingLang') || 'fr,en' }),
                API.mangas.pagesFor(sourceA, chapterId),
            ]);
        } catch (e) {
            panneDePage('', e);
            return;
        }
        const chap = (chaps.results || []).find(c => c.id === chapterId);
        numero = chap?.chapter ?? '?';
        $('cmpTitre').textContent = manga.title;
        $('cmpSous').textContent = `Chapitre ${numero}${chap?.title && !/^chapitre\s*[\d.]+$/i.test(chap.title) ? ` · ${chap.title}` : ''}`;
        document.title = `Inko — ${manga.title}, chapitre ${numero}`;
        const nomA = (await API.sources.list().catch(() => [])).find?.(s => s.id === sourceA)?.name || sourceA;
        colonne($('cmpA'), { nom: nomA, pages: pages.pages || [] });

        $('cmpB').innerHTML = '<div class="skeleton cmp-page"></div>';
        const autres = await sourcesAvecLaSerie(manga.title);
        autresSources = autres.length;
        const select = $('cmpSourceB');
        if (!autres.length) {
            select.innerHTML = '<option>Aucune autre source</option>';
            colonne($('cmpB'), { vide: { icone: 'puzzle', titre: 'Aucune autre source activée ne propose cette série.', texte: 'Active ou ajoute une source, puis reviens ici.', actions: [{ libelle: 'Voir mes sources', href: 'sources.html' }] } });
            return;
        }
        select.innerHTML = autres.map((a, i) => `<option value="${i}">${MH.esc(a.nom)}</option>`).join('');
        select.disabled = false;
        const voulue = autres.findIndex(a => a.source === params.get('b'));
        if (voulue > 0) select.value = String(voulue);
        select.addEventListener('change', () => chargerB(autres[+select.value]));
        $('cmpAdopter').addEventListener('click', adopter);
        // Rien à déplacer pour une série qui n'est pas suivie ici.
        // Au premier lancement la session s'ouvre pendant que la page se remplit :
        // sans l'attendre, « Adopter » restait caché jusqu'au prochain passage.
        await API.ready?.catch(() => false);
        try { suivie = !!API.isLoggedIn?.() && (await API.me.favorites()).some(f => f.mangaId === mangaId && (!f.source || f.source === sourceA)); } catch (e) { suivie = false; }
        chargerB(autres[+select.value || 0]);
        const nette = $('cmpNette');
        nette.hidden = false;
        nette.addEventListener('click', () => chercherPlusNette(autres));
        if (params.get('nette') === '1') chercherPlusNette(autres);
    });
})();
