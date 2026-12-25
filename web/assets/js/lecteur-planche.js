// lecteur-planche.js — LEC-01, LEC-03 et SOC-07 : une planche qui ne vient pas, le menu d'une planche, y réagir
//
// `L` est l'état du lecteur, en LECTURE SEULE : seul chapitre.js le modifie.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.planche = function (L) {
    'use strict';
    const MH = window.MH, APPUI = 500, TOLERANCE = 10;

    const numero = (img) => +img.dataset.idx + 1;
    const echecs = () => [...document.querySelectorAll('.reader-img-fail')];

    // ── Une planche en échec ────────────────────────────────
    function relancer(bloc) {
        const img = bloc.previousElementSibling;
        bloc.remove();
        if (!img) return;
        delete img.dataset.triedSaver;
        delete img.dataset.triedDirect;   // le proxy a pu revenir depuis
        img.style.display = '';
        img.dataset.state = '';           // repasse en « à charger » (défilement virtualisé)
        img.removeAttribute('src');
        L.enqueueLoad(img);               // repasse par la file bornée
    }
    /** « Réessayer les N manquantes » ne sert qu'à partir de deux. */
    function compter() {
        const l = echecs();
        for (const b of l) {
            const tout = b.querySelector('[data-echec="tout"]');
            tout.hidden = l.length < 2;
            tout.textContent = `Réessayer les ${l.length} manquantes`;
        }
    }
    function afficherEchec(img) {
        if (img.nextElementSibling?.classList.contains('reader-img-fail')) return;
        const bloc = document.createElement('div');
        bloc.className = 'reader-img-fail';
        bloc.setAttribute('role', 'group');
        bloc.setAttribute('aria-label', `Page ${numero(img)} introuvable`);
        bloc.innerHTML = MH.html`<div class="reader-img-fail-msg">Page ${numero(img)} introuvable</div>
            <div class="reader-img-fail-actions">
                <button type="button" class="btn btn-primary btn-sm" data-echec="une">Réessayer</button>
                <button type="button" class="btn btn-secondary btn-sm" data-echec="tout" hidden></button>
                <button type="button" class="btn btn-secondary btn-sm" data-echec="ailleurs">Lire sur une autre source</button>
                <button type="button" class="btn btn-ghost btn-sm" data-echec="diagnostic">Copier le diagnostic</button>
            </div>`;
        bloc.addEventListener('click', (e) => {
            const b = e.target.closest('[data-echec]');
            if (!b) return;
            // Le bloc vit DANS la zone de lecture : sans ça, réessayer tournerait la page.
            e.stopPropagation();
            if (b.dataset.echec === 'une') { relancer(bloc); compter(); }
            else if (b.dataset.echec === 'tout') echecs().forEach(relancer);
            else if (b.dataset.echec === 'ailleurs') ailleurs(b);
            else copierDiagnostic(img);
        });
        img.style.display = 'none';
        img.after(bloc);
        compter();
    }

    /** Les pages du même chapitre chez une autre source ; la progression reste ici. */
    async function ailleurs(bouton) {
        const texte = bouton.textContent;
        bouton.disabled = true;
        bouton.textContent = 'Recherche…';
        try {
            const enPanne = window.API.sources.current;
            const t = await MH.sourceSecours.chercher({ titre: L.manga.title, numero: L.currentChap.chapter, enPanne, API: window.API, MH });
            if (!t) { MH.toast('Aucune autre source ne propose ce chapitre'); return; }
            L.remplacerPages(t.pages);
            L.annoncerSecours(enPanne, t.nomSource);
        } catch (e) { MH.toastErreur(e); } finally { bouton.disabled = false; bouton.textContent = texte; }
    }

    function diagnostic(img) {
        let hote = '?';
        try { hote = new URL(L.pages[+img.dataset.idx].url, location.href).hostname; } catch (e) { /* adresse illisible */ }
        return [`Source : ${window.API.sources.current}`, `Série : ${L.manga.title} (${L.manga.id})`,
            `Chapitre : ${L.currentChap.chapter} (${L.currentChap.id})`, `Page : ${numero(img)} / ${L.totalPages}`,
            `Hôte de l’image : ${hote}`, `État : ${img.naturalWidth ? `chargée, ${img.naturalWidth} × ${img.naturalHeight}` : 'en échec'}`,
            `Date : ${new Date().toISOString()}`].join('\n');
    }
    async function copierDiagnostic(img) {
        const texte = diagnostic(img);
        try { await navigator.clipboard.writeText(texte); MH.toast('Diagnostic copié : tu peux le coller dans un signalement'); }
        catch (e) { MH.toast(texte); }
    }

    // ── Le menu d'une planche ───────────────────────────────
    async function octets(img) {
        const r = await fetch(img.dataset.origine || img.currentSrc || img.src);      // jamais la version redessinée (LEC-14)
        if (!r.ok) throw new Error('Cette image ne peut pas être récupérée.');
        return r.blob();
    }
    /** L'image d'une page affichée, pour la joindre à une note (STA-08). */
    function imageDePage(page) {
        const img = document.querySelector(`#readerPagesArea .reader-page-img[data-idx="${page - 1}"]`);
        if (!img) throw new Error('Cette page n’est pas affichée.');
        return octets(img);
    }
    const nomFichier = (img, type) => `${L.manga.title} - ${L.currentChap.chapter} - ${String(numero(img)).padStart(3, '0')}`
        .replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 120) + '.' + ((/image\/(jpeg|png|webp|gif|avif)/.exec(type) || [])[1] || 'jpg').replace('jpeg', 'jpg');

    async function enregistrer(img) {
        const b = await octets(img), a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        a.download = nomFichier(img, b.type);
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }
    async function partager(img) {
        const b = await octets(img), f = new File([b], nomFichier(img, b.type), { type: b.type });
        if (!navigator.canShare?.({ files: [f] })) { MH.toast('Le partage d’image n’est pas possible ici'); return; }
        try { await navigator.share({ files: [f] }); } catch (e) { if (e?.name !== 'AbortError') throw e; }
    }
    /** Le presse-papiers n'accepte que le PNG. La promesse est passée telle quelle : Safari exige l'appel DANS le clic. */
    async function copier(img) {
        const png = octets(img).then(async (b) => {
            const bmp = await window.createImageBitmap(b), c = document.createElement('canvas');
            c.width = bmp.width; c.height = bmp.height;
            c.getContext('2d').drawImage(bmp, 0, 0);
            return new Promise((ok, ko) => c.toBlob((x) => (x ? ok(x) : ko(new Error('conversion impossible'))), 'image/png'));
        });
        await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': png })]);
        MH.toast('Image copiée');
    }
    async function enCouverture(img) {
        const API = window.API, f = (await API.me.favorites()).find((x) => x.mangaId === L.manga.id);
        if (!f) { MH.toast('Ajoute d’abord la série à ta bibliothèque'); return; }
        await MH.charger('assets/js/serie-perso.js');
        await API.me.definirPerso(L.manga.id, { ...(f.perso || {}), cover: await window.MHPerso.reduire(await octets(img)) });
        MH.toast('Couverture changée');
    }
    function recharger(img) {
        img.classList.remove('loaded');
        img.dataset.state = '';
        img.removeAttribute('src');
        L.enqueueLoad(img);
    }

    // ── Réagir (SOC-07) ─────────────────────────────────────
    let reactions = null;
    /** Chargé une fois le chapitre affiché ; `auBout`, quand il est fini. */
    async function reagir(auBout) {
        // Un chapitre court se finit avant que la session soit ouverte : on l'attend.
        await (window.API.ready || Promise.resolve());
        if (!window.API.isLoggedIn()) return;
        try {
            await MH.charger('assets/js/lecteur-reactions.js');
            reactions = reactions || window.MHLecteur.reactions(L);
            await reactions.charger(auBout);
            demanderMoteur();
            return reactions;
        } catch (e) { MH.err?.('lecteur-planche.js', e); }
    }

    // ── Lire une bulle (LEC-15) ─────────────────────────────
    let moteurTexte = null, demande = null;
    /** Le menu ne propose de lire que si le hub a un moteur pour ça. */
    function demanderMoteur() {
        if (!window.API.moteurs) return Promise.resolve();
        return (demande = demande || (async () => {
            await (window.API.ready || Promise.resolve());
            if (!window.API.isLoggedIn()) { demande = null; return; }
            try { moteurTexte = (await window.API.moteurs.ouverts()).texte || null; } catch (e) { demande = null; }
            boutonLire(document.getElementById('btnLirePage'));
        })());
    }
    async function lireBulle(img) {
        await MH.charger('assets/js/lecteur-texte.js');
        await window.MHLecteur.texte(L).lire(img, moteurTexte, octets);
    }

    // ── Le texte de la page, case par case (A11-07) ─────────
    let ecoute = null;
    const ecouter = () => (ecoute = ecoute || MH.charger('assets/js/lecteur-texte.js').then(() => MH.charger('assets/js/lecteur-ecoute.js'))
        .then(() => window.MHLecteur.ecoute(L, moteurTexte, octets)));
    async function lirePage() {
        try {
            await demanderMoteur();
            if (!moteurTexte) { MH.toast('Aucun moteur de lecture n’est relié au hub.'); return; }
            await (await ecouter()).ouvrir();
        } catch (e) { MH.toastErreur(e); }
    }
    const boutonLire = (b) => { if (b) { b.hidden = !moteurTexte; b.onclick = lirePage; } };
    /** À chaque page affichée : rien, sauf si on a demandé qu'elle soit lue. */
    async function pageTournee() {
        if (!ecoute && !window.Storage?.getPref?.('ecoute_pages')) return;
        try { await demanderMoteur(); if (moteurTexte) (await ecouter()).pageAffichee(); } catch (e) { MH.err?.('lecteur-planche.js', e); }
    }

    // ── Les petits scans redessinés (LEC-14) ────────────────
    let net = null;
    const nettete = () => (net = net || MH.charger('assets/js/lecteur-nettete.js').then(() => window.MHLecteur.nettete(L)));
    const petite = (img) => img.tagName === 'IMG' && img.naturalWidth > 0 && (!!img.dataset.origine || img.naturalWidth <= 1300) && !!window.WebGL2RenderingContext;

    const fermer = () => document.getElementById('menuPlanche')?.remove();
    function ouvrir(img, x, y) {
        fermer();
        const natif = !!window.INKO_NATIF?.dansApp;
        // Une application Android n'a ni téléchargement par lien ni partage web.
        const actions = [
            !!moteurTexte && ['Lire une bulle', lireBulle],
            !!moteurTexte && ['Texte de la page', lirePage],
            !natif && ['Enregistrer l’image', enregistrer],
            !!navigator.canShare && ['Partager l’image', partager],
            !!window.ClipboardItem && !!navigator.clipboard?.write && ['Copier l’image', copier],
            window.API.isLoggedIn() && ['Noter cette page', (im) => L.noterPage(numero(im))],
            window.API.isLoggedIn() && ['Définir comme couverture', enCouverture],
            petite(img) && ['Netteté : avant et après', async (im) => (await nettete()).comparer(im, { x, y })],
            ['Recharger la planche', recharger],
            ['Copier le diagnostic', copierDiagnostic],
        ].filter(Boolean);
        const menu = document.createElement('div');
        menu.id = 'menuPlanche';
        menu.className = 'menu-planche';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', `Page ${numero(img)}`);
        menu.innerHTML = MH.html`${actions.map(([nom], i) => MH.html`<button type="button" role="menuitem" data-i="${i}">${nom}</button>`)}`;
        const signes = reactions?.rangee(numero(img), fermer);
        if (signes) menu.prepend(signes);
        document.body.appendChild(menu);
        const r = menu.getBoundingClientRect();
        menu.style.left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8)) + 'px';
        menu.style.top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) + 'px';
        menu.addEventListener('click', async (e) => {
            const b = e.target.closest('[data-i]');
            if (!b) return;
            fermer();
            try { await actions[+b.dataset.i][1](img); } catch (err) { MH.toastErreur(err); }
        });
        MH.menuClavier(menu, null, fermer);
    }

    /** La planche sous un point : les zones de changement de page la recouvrent. */
    function plancheSous(x, y) {
        return document.elementsFromPoint(x, y).find((e) => e.classList.contains('reader-page-img') && e.dataset.idx) || null;
    }
    function installer(zone) {
        if (!zone || zone.dataset.menuPlanche) return;
        zone.dataset.menuPlanche = '1';
        if (window.Storage?.getPref?.('reader_net') === '1') nettete().then((n) => n.suivre()).catch((e) => MH.err?.('lecteur-planche.js', e));
        zone.addEventListener('contextmenu', (e) => {
            // Maj + clic droit : le menu du navigateur, comme partout.
            if (e.shiftKey && e.button === 2) return;
            const img = plancheSous(e.clientX, e.clientY);
            if (!img) return;
            e.preventDefault();
            if (!document.getElementById('menuPlanche')) ouvrir(img, e.clientX, e.clientY);
        });
        let minuteur = null, x0 = 0, y0 = 0, ouvertIci = false;
        const oublier = () => clearTimeout(minuteur);
        zone.addEventListener('touchstart', (e) => {
            oublier();
            ouvertIci = false;
            if (e.touches.length !== 1 || e.target.closest('button, a, .reader-img-fail')) return;
            x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
            minuteur = setTimeout(() => {
                const img = plancheSous(x0, y0);
                if (!img) return;
                ouvertIci = true;
                window.MH.vibrer?.('leger');
                ouvrir(img, x0, y0);
            }, APPUI);
        }, { passive: true });
        zone.addEventListener('touchmove', (e) => {
            if (Math.hypot(e.touches[0].clientX - x0, e.touches[0].clientY - y0) > TOLERANCE) oublier();
        }, { passive: true });
        // Lever le doigt ne doit ni tourner la page, ni refermer le menu.
        zone.addEventListener('touchend', (e) => { oublier(); if (ouvertIci) { e.preventDefault(); e.stopPropagation(); } }, { capture: true, passive: false });
        zone.addEventListener('touchcancel', oublier, { passive: true });
        // Maj+F10 ou la touche Menu : la planche affichée, sans souris.
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
            if (document.activeElement && document.activeElement !== document.body) return;
            const img = zone.querySelector(`.reader-page-img[data-idx="${L.currentPage - 1}"]`);
            if (!img) return;
            e.preventDefault();
            const r = img.getBoundingClientRect();
            ouvrir(img, r.left + r.width / 2, Math.max(60, r.top + 60));
        });
        document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('#menuPlanche')) fermer(); });
        window.addEventListener('scroll', fermer, { passive: true });
    }

    return { afficherEchec, imageDePage, installer, diagnostic, reagir, lirePage, boutonLire, pageTournee, nettete };
};
