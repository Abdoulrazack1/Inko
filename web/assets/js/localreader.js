// localreader.js — Lecteur de fichiers locaux importés (CBZ/CBR images, EPUB texte)
// Décompresse côté client avec JSZip ; aucun contenu ne transite ailleurs.
(function () {
    'use strict';

    // Cette page se passe de global.js (l'en-tête, la recherche, la palette) :
    // elle perdait aussi ses messages — « Rien à lire dans ce chapitre » ne
    // s'affichait jamais — et ses erreurs, avalées par `MH?.err?.` (ARC-06).
    window.MH = window.MH || {};
    window.MH.err = window.MH.err || ((ou, e) => console.warn('[inko]', ou, e));
    window.MH.toast = window.MH.toast || ((texte, duree = 2500) => {
        const el = document.createElement('div');
        el.className = 'toast';
        el.setAttribute('role', 'alert');
        el.textContent = texte;
        document.body.appendChild(el);
        setTimeout(() => el.remove(), duree);
    });

    window.MH.toastErreur = window.MH.toastErreur || ((e) => window.MH.toast(e?.message || 'Action impossible'));
    /** « Annuler » après coup : le même bandeau que global.js, sans son raccourci. */
    window.MH.annuler = window.MH.annuler || ((message, { surAnnulation }) => {
        document.querySelector('.undo-bar')?.remove();
        const bar = document.createElement('div');
        bar.className = 'undo-bar';
        bar.setAttribute('role', 'status');
        const texte = document.createElement('span');
        texte.className = 'undo-bar-texte';
        texte.textContent = message;
        const action = document.createElement('button');
        action.type = 'button';
        action.className = 'undo-bar-action';
        action.textContent = 'Annuler';
        action.addEventListener('click', () => { bar.remove(); Promise.resolve(surAnnulation()).catch(window.MH.toastErreur); });
        bar.append(texte, action);
        document.body.appendChild(bar);
        setTimeout(() => bar.remove(), 8000);
    });

    /** Un script à la demande : la police importée, pdf.js. */
    window.MH.charger = window.MH.charger || ((src) => new Promise((ok, ko) => {
        const s = document.createElement('script');
        s.src = src;
        s.async = true;
        s.onload = () => ok(true);
        s.onerror = () => ko(new Error(src));
        document.head.appendChild(s);
    }));
    // Le « retour » d'Android referme les réglages au lieu de quitter le livre
    // (`MH.retour` dans global.js ; ici il n'y a jamais qu'un panneau ouvert).
    let retourEnCours = false;
    window.MH.surcouche = window.MH.surcouche || ((fermerReel) => {
        let ouvert = true;
        const finir = () => { if (!ouvert) return; ouvert = false; window.removeEventListener('popstate', finir); fermerReel(); };
        const poser = () => { if (!ouvert) return; history.pushState({ mhSurcouche: 1 }, ''); window.addEventListener('popstate', finir); };
        // Refermé puis rouvert aussitôt : on attend que le retour ait abouti.
        if (retourEnCours) window.addEventListener('popstate', () => setTimeout(poser), { once: true });
        else poser();
        return () => {
            if (!ouvert) return;
            finir();
            retourEnCours = true;
            window.addEventListener('popstate', () => { retourEnCours = false; }, { once: true });
            history.back();
        };
    });

    const params = new URLSearchParams(location.search);
    const id   = params.get('id');
    const type = (params.get('type') || '').toLowerCase();
    const body = document.getElementById('lrBody');
    const titleEl = document.getElementById('lrTitle');

    // A11Y-01 : le nom du fichier ouvert vit dans la barre, qui n'est pas un
    // titre. On le recopie dans le `h1` lu — sinon toute lecture d'un fichier
    // importe s'annonce pareil.
    function titrerPourLecteurs(texte) {
        const h = document.getElementById('lrTitreA11y');
        if (h && texte) h.textContent = texte;
    }

    const IMG_RE = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;
    const blobUrls = [];
    const mkUrl = (blob) => { const u = URL.createObjectURL(blob); blobUrls.push(u); return u; };
    window.addEventListener('beforeunload', () => blobUrls.forEach(u => URL.revokeObjectURL(u)));

    // Les positions, partagées avec l'écoute des livres audio (positions-fichiers.js).
    const { lire: progLire, garder, ecrire: progEcrire, recevoir: progPull } = window.MH.positions;
    const progLoad = () => progLire(id);
    const progSave = (data) => { garder(id, data); koreaderSeul?.noter(id); };

    // INT-02 : une liseuse KOReader synchronisée avec Inko a peut-être lu plus
    // loin. Sa position, si elle est plus récente, devient celle d'ouverture.
    let koreaderSeul = null;   // MOB-35 : sur téléphone, le fichier est ici et le serveur ailleurs
    async function progKoreader() {
        const seul = !!window.INKO_AUTONOME;
        if (seul ? !localStorage.getItem('inko_koreader') : !window.API?.isLoggedIn?.() || !window.API.local?.koreader) return;
        try {
            if (seul) {
                await window.MH.charger('assets/js/koreader-regles.js');
                await window.MH.charger('assets/js/koreader-seul.js');
                koreaderSeul = window.InkoKoreaderSeul;
            }
            const r = await (koreaderSeul ? koreaderSeul.position(id, type, progLoad) : window.API.local.koreader(id));
            const p = r && r.position;
            const local = progLoad();
            if (!p || (local && (local.at || 0) >= (p.at || 0))) return;
            progEcrire(id, p);
            window.MH?.toast?.(r.appareil ? `Reprise à ta position sur ${r.appareil}.` : 'Reprise à ta position sur ta liseuse.');
        } catch (e) { /* hors-ligne ou hub ancien : la position d'Inko reste valable */ }
    }

    // Suit la page (image/canvas) en haut du viewport dans un conteneur empilé et
    // enregistre son index (débounce). Utilisé pour CBZ et PDF.
    function trackPages(cont) {
        const io = new IntersectionObserver((entries) => {
            // Page par page, c'est planches-fichier.js qui dit où on en est.
            for (const e of entries) if (e.isIntersecting && !vue?.tournee()) noterPage(cont, +e.target.dataset.idx || 0);
        }, { rootMargin: '0px 0px -80% 0px' });   // « courante » = proche du haut
        [...cont.children].forEach(el => io.observe(el));
        // Tout en bas, la dernière page n'atteint pas toujours le haut : elle est lue quand même.
        window.addEventListener('scroll', () => {
            if (!vue?.tournee() && window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) noterPage(cont, cont.children.length - 1);
        }, { passive: true });
    }
    let attenteDePage;
    function noterPage(cont, page) {
        const total = cont.children.length;
        avancement(total > 1 ? Math.round((page / (total - 1)) * 100) : 100, `${page + 1} / ${total}`);
        clearTimeout(attenteDePage);
        // `total` : KOReader compare des pourcentages (INT-02).
        attenteDePage = setTimeout(() => progSave({ mode: 'page', page, total }), 400);
    }

    // Ramène la vue sur l'enfant `index`. Comme les images se chargent en asynchrone
    // et décalent la mise en page, on re-scrolle à chaque chargement d'une image
    // précédente, jusqu'à ce que l'utilisateur bouge lui-même.
    function restoreToChild(cont, index) {
        const target = cont.children[index];
        if (!target) return;
        let userMoved = false;
        const scroll = () => { if (!userMoved) target.scrollIntoView({ block: 'start' }); };
        const before = [...cont.children].slice(0, index + 1)
            .filter(n => n.tagName === 'IMG' && !n.complete);
        const handlers = [];
        const cleanup = () => handlers.forEach(([im, h]) => { im.removeEventListener('load', h); im.removeEventListener('error', h); });
        const onUser = () => { userMoved = true; cleanup(); };
        let pending = before.length;
        before.forEach(im => {
            const h = () => { scroll(); if (--pending <= 0) cleanup(); };
            im.addEventListener('load', h); im.addEventListener('error', h);
            handlers.push([im, h]);
        });
        window.addEventListener('wheel', onUser, { once: true, passive: true });
        window.addEventListener('touchmove', onUser, { once: true, passive: true });
        window.addEventListener('keydown', onUser, { once: true });
        scroll();
    }

    // ── Les barres communes (UXD-27) ─────────────────────────
    let pied = null, vue = null;
    /** Où on en est : barre fine, texte sur PC, curseur au téléphone. */
    function avancement(pct, texte) {
        document.getElementById('novelProgressFill').style.width = pct + '%';
        document.getElementById('lrOu').textContent = texte;
        pied?.avancer(pct, texte);
    }
    /** Lecteur de planches (CBZ, PDF) : le curseur va d'une page à l'autre. */
    async function barresDePages(cont, total, voir) {
        compter();
        const aller = (n) => (vue ? vue.aller(n) : cont.children[n]?.scrollIntoView({ block: 'start' }));
        pied = window.MHBarre.pied({ quoi: 'Aller à une page', deplacer: (pct) => aller(Math.round((pct / 100) * (total - 1))) });
        document.getElementById('lecteurPied').classList.add('sans-chapitres');
        avancement(0, `1 / ${total}`);
        window.MHBarre.effacer({ zone: body, tourner: (cote) => { if (!vue?.tournee()) return false; vue.versCote(cote); return true; } });
        // M38 : page par page, sens de lecture, touches. Sans ce script, on défile.
        try { await Promise.all([window.MH.charger('assets/js/planches-fichier.js'), window.MH.charger('assets/js/touches-lecteur.js')]); } catch (e) { return; }
        const place = progLoad();
        vue = window.MHPlanches.creer({ cont, id: String(id), depart: place?.mode === 'page' ? place.page : 0, surPage: (n) => { voir(n); noterPage(cont, n); } });
        const btn = document.getElementById('lrReglages');
        btn.hidden = false;
        btn.addEventListener('click', vue.basculer);
    }
    /** STA-03 : un fichier à soi compte comme le reste, sous « Mes fichiers ». */
    function compter() { window.MH.compterLaLecture?.({ mangaId: String(id), source: 'fichier' }); }
    /** Le titre donné à l'import, sinon celui du fichier. */
    async function titreImporte() {
        try {
            const l = await window.API.local.list();
            return (l.items || l).find((x) => String(x.id) === String(id))?.title || '';
        } catch (e) { return ''; }
    }

    document.addEventListener('DOMContentLoaded', init);

    async function init() {
        await (window.API?.ready || Promise.resolve());
        if (!window.API?.isLoggedIn?.()) {
            // Audit N1 : message honnête (le lecteur local exige une session)
            fail('Connexion requise — recharge la page pour rétablir la session.');
            return;
        }
        if (!id) {
            // Ouverte sans fichier, cette page n'a rien à montrer : « Mes
            // fichiers » les liste tous, et en reçoit de nouveaux.
            location.replace('import.html');
            return;
        }
        if (type === 'm4b' || type === 'mp3') { location.replace(window.API.local.lien(id, type)); return; }   // FMT-08
        const FORMATS = { pdf: 'PDF', epub: 'EPUB', cbz: 'CBZ', cbr: 'CBR' };
        titrerPourLecteurs(`Lecture d'un fichier ${FORMATS[type] || 'importé'}`);

        try {
            await progPull();   // audit MD2 : reprend la position la plus récente du compte
            await progKoreader();
            // Mode autonome : le fichier vit dans IndexedDB, pas derrière une
            // URL. `API.local.fileUrl()` désignerait le hub — une adresse qui
            // n'existe pas ici, et l'ouverture échouerait sur un « Fichier
            // introuvable » alors que le fichier est bien là.
            let buf;
            if (window.INKO_AUTONOME && window.INKO_FICHIERS_LOCAUX) {
                buf = await window.INKO_FICHIERS_LOCAUX.contenu(id);
            } else {
                const res = await fetch(API.local.fileUrl(id), { headers: { Authorization: 'Bearer ' + API.token } });
                if (res.status >= 400 && res.status < 500) {
                    fail('Il a peut-être été supprimé. Tes autres fichiers sont toujours là.', { titre: 'Fichier introuvable' });
                    return;
                }
                if (!res.ok) throw new Error('Le serveur ne répond pas. Réessaie dans un instant.');
                buf = await res.arrayBuffer();
            }

            if (type === 'pdf') { await renderPdf(buf); return; }

            if (typeof JSZip === 'undefined') { fail('Décompresseur (JSZip) non chargé.'); return; }
            let zip;
            try { zip = await JSZip.loadAsync(buf); }
            catch (e) {
                if (type === 'cbr') return fail('Ce CBR a été importé avant la conversion automatique. Supprime-le puis importe-le de nouveau : Inko le convertira en CBZ.');
                throw new Error('Archive illisible ou corrompue.');
            }
            if (type === 'epub') await renderEpub(zip);
            else await renderImages(zip);
        } catch (e) { fail(e.message); }
    }

    // Audit PERF-06 : pdf.min.js (313 Ko) était chargé par un <script> en dur
    // sur localreader.html, donc AUSSI pour ouvrir un CBZ ou un EPUB — qui
    // n'en ont aucun besoin. On ne le charge plus qu'au moment d'ouvrir un PDF.
    // (pdf.worker.min.js, 1 Mo, n'était déjà tiré qu'à l'exécution par pdf.js.)
    function loadPdfJs() {
        if (window.pdfjsLib) return Promise.resolve(true);
        return window.MH.charger('assets/vendor/pdf.min.js').then(() => !!window.pdfjsLib, () => false);
    }

    // ── PDF : rendu page par page sur canvas (pdf.js) ──
    async function renderPdf(buf) {
        if (!window.pdfjsLib) await loadPdfJs();
        const pdfjs = window.pdfjsLib;
        if (!pdfjs) {
            // PERF-03 : pdf.js (313 Ko) et son ouvrier (1 Mo) ne sont PAS
            // précachés — 1,4 Mo à l'installation pour une page que la plupart
            // n'ouvrent jamais. Le service worker les garde après le premier
            // usage, mais avant celui-ci, hors ligne, le chargement échoue.
            //
            // « Lecteur PDF non chargé » était exact et inutile : ça n'explique
            // ni pourquoi le CBZ d'à côté s'ouvre, ni ce qu'il faut faire.
            // C'est précisément l'échec silencieux que relève l'audit.
            return navigator.onLine === false
                ? fail('Il n’a pas encore été téléchargé, et tu es hors ligne. Ouvre un PDF '
                     + 'une fois connecté : le lecteur (1,4 Mo) sera alors conservé et '
                     + 'fonctionnera hors ligne. Les CBZ et les EPUB, eux, s’ouvrent sans lui.',
                { icone: 'page', titre: 'Lecteur PDF indisponible hors ligne' })
                : fail('Le lecteur PDF n’a pas pu être chargé — réessaie dans un instant.');
        }
        pdfjs.GlobalWorkerOptions.workerSrc = 'assets/vendor/pdf.worker.min.js';
        let doc;
        try { doc = await pdfjs.getDocument({ data: buf }).promise; }
        catch (e) { return fail('PDF illisible ou protégé.'); }
        titleEl.textContent = await titreImporte() || 'PDF';
        titrerPourLecteurs(titleEl.textContent);
        body.innerHTML = `<div class="lr-images" id="lrPdf"></div>`;
        const cont = document.getElementById('lrPdf');
        const width = Math.min(900, (cont.clientWidth || 900));
        // Toutes les pages ont leur place dès l'ouverture, à la taille de la
        // première ; seules les pages proches sont dessinées. Un PDF de 300
        // pages gardait 300 images en mémoire, et n'avait ses barres qu'à la fin.
        const forme = (await doc.getPage(1)).getViewport({ scale: 1 });
        const cadres = Array.from({ length: doc.numPages }, (_, i) => {
            const cadre = document.createElement('div');
            cadre.className = 'lr-feuille';
            cadre.dataset.idx = String(i);
            cadre.style.aspectRatio = `${forme.width}/${forme.height}`;
            cont.appendChild(cadre);
            return cadre;
        });
        const etat = new Map();   // page → dessin en cours ou fini
        async function dessiner(i) {
            if (!cadres[i] || etat.has(i)) return;
            const jeton = {};
            etat.set(i, jeton);
            try {
                const page = await doc.getPage(i + 1);
                const vp = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
                const canvas = document.createElement('canvas');
                canvas.width = Math.floor(vp.width);
                canvas.height = Math.floor(vp.height);
                await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
                if (etat.get(i) !== jeton) return;   // passée loin entre-temps
                cadres[i].style.aspectRatio = `${vp.width}/${vp.height}`;
                cadres[i].replaceChildren(canvas);
            } catch (e) { etat.delete(i); }
        }
        const voir = (centre) => {
            for (let d = 0; d <= 2; d++) { dessiner(centre + d); dessiner(centre - d); }
            for (const i of [...etat.keys()]) if (Math.abs(i - centre) > 8) { etat.delete(i); cadres[i].replaceChildren(); }
        };
        const guet = new IntersectionObserver((l) => l.forEach((e) => { if (e.isIntersecting) voir(+e.target.dataset.idx); }), { rootMargin: '100% 0px' });
        cadres.forEach((c) => guet.observe(c));
        const place = progLoad(), depart = place && place.mode === 'page' ? place.page : 0;
        voir(depart);
        if (depart) cadres[depart]?.scrollIntoView({ block: 'start' });
        await barresDePages(cont, cadres.length, voir);
        trackPages(cont);
    }

    // DESK-03 : cette page rendait 44 caractères — « Aucun fichier indiqué. »
    // et rien d'autre. Elle n'était pas cassée, mais elle en avait l'air, et
    // n'offrait aucune issue. Un message d'erreur doit dire quoi faire.
    function fail(msg, options) {
        titleEl.textContent = (options && options.titre) || 'Lecture impossible';
        const actions = (options && options.actions) || [
            { libelle: 'Mes fichiers importés', href: 'import.html' },
            { libelle: 'Ma bibliothèque', href: 'bibliotheque.html' },
        ];
        // `global.js` n'est PAS chargé ici : cette page de lecture est
        // volontairement allégée, et l'y tirer pour un état vide serait un
        // mauvais échange. `global.css` l'est, en revanche — on écrit donc le
        // même balisage, qui hérite du même style.
        body.innerHTML = `
            <div class="mh-etat-vide lr-panne" data-signe="迷">
                <div class="mh-vide-titre">${escapeHtml((options && options.titre) || 'Lecture impossible')}</div>
                <div class="mh-vide-texte">${escapeHtml(msg)}</div>
                <div class="mh-vide-actions">${actions.map((a, i) =>
        `<a class="btn ${i === 0 ? 'btn-primary' : 'btn-ghost'}" href="${escapeHtml(a.href)}">${escapeHtml(a.libelle)}</a>`
    ).join('')}</div>
            </div>`;
    }

    // ── CBZ / CBR : images empilées ──
    async function renderImages(zip) {
        const names = Object.keys(zip.files)
            // Les archives faites sur Mac embarquent `__MACOSX/._page.jpg` : des
            // fichiers de métadonnées qui portent une extension d'image et
            // comptaient comme des planches vides (5 pages pour 3, relevé).
            .filter(n => !zip.files[n].dir && IMG_RE.test(n) && !/(^|\/)(__MACOSX\/|\._|\.)/.test(n))
            .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
        if (!names.length) return fail('Aucune image trouvée dans cette archive.');
        titleEl.textContent = await titreImporte() || 'CBZ';
        titrerPourLecteurs(titleEl.textContent);
        body.innerHTML = `<div class="lr-images" id="lrImages"></div>`;
        const cont = document.getElementById('lrImages');

        // 1) Structure affichée immédiatement : tous les <img> sont créés d'abord,
        //    avec une hauteur RÉSERVÉE (aspect-ratio) — la barre de défilement est
        //    juste dès le départ et la page n'attend aucune décompression.
        const imgs = names.map((_, i) => {
            const im = new Image();
            im.dataset.idx = i; im.alt = 'Page ' + (i + 1);
            im.style.aspectRatio = '1/1.45';   // affiné à la vraie valeur une fois décompressée
            cont.appendChild(im);
            return im;
        });

        // 2) Décompression VIRTUALISÉE : un volume complet (300-500 pages) ne tient
        //    pas en mémoire si on décompresse tout. Avant, chaque page était
        //    décompressée en blob et son objectURL n'était libéré qu'à la fermeture
        //    → ~400 Mo retenus sur un volume. Désormais : seules les pages proches
        //    sont décompressées, les lointaines sont libérées (revokeObjectURL).
        const NEAR = 3, KEEP = 10, CONCURRENCY = 4;
        const urls = new Map();                 // idx -> objectURL vivant
        let queue = [], active = 0;

        function unload(i) {
            const u = urls.get(i);
            if (!u) return;
            URL.revokeObjectURL(u);             // libère vraiment la mémoire
            urls.delete(i);
            imgs[i].removeAttribute('src');
            imgs[i].dataset.state = '';
        }
        function enqueue(i) {
            const im = imgs[i];
            if (!im || im.dataset.state) return;   // 'loading' ou 'loaded'
            im.dataset.state = 'loading';
            queue.push(i);
            pump();
        }
        function pump() {
            while (active < CONCURRENCY && queue.length) {
                const i = queue.shift();
                active++;
                zip.files[names[i]].async('blob')
                    .then(blob => {
                        if (imgs[i].dataset.state !== 'loading') return;   // déchargée entre-temps
                        const u = URL.createObjectURL(blob);
                        urls.set(i, u);
                        imgs[i].onload = () => {
                            if (imgs[i].naturalWidth) {
                                imgs[i].style.aspectRatio = `1/${imgs[i].naturalHeight / imgs[i].naturalWidth}`;
                            }
                        };
                        imgs[i].src = u;
                        imgs[i].dataset.state = 'loaded';
                    })
                    .catch(() => { imgs[i].alt = 'Page ' + (i + 1) + ' illisible'; imgs[i].dataset.state = ''; })
                    .finally(() => { active--; pump(); });
            }
        }
        function refresh(center) {
            for (let i = 0; i < imgs.length; i++) {
                const d = Math.abs(i - center);
                if (d <= NEAR) enqueue(i);
                else if (d > KEEP) unload(i);
            }
        }

        if ('IntersectionObserver' in window) {
            const io = new IntersectionObserver(ents => {
                ents.forEach(e => { if (e.isIntersecting) refresh(+e.target.dataset.idx); });
            }, { threshold: 0.1, rootMargin: '150% 0px' });
            imgs.forEach(im => io.observe(im));
        } else {
            imgs.forEach((_, i) => enqueue(i));
        }

        const saved = progLoad();
        await barresDePages(cont, imgs.length, refresh);
        trackPages(cont);
        if (vue?.tournee()) { /* la page est déjà montrée */ }
        else if (saved && saved.mode === 'page' && saved.page) {
            restoreToChild(cont, saved.page);
            refresh(Math.max(0, saved.page - 1));
        } else {
            refresh(0);
        }
        // Libère tout ce qui reste à la fermeture du fichier
        window.addEventListener('beforeunload', () => urls.forEach(u => URL.revokeObjectURL(u)));
    }

    // ── EPUB : texte (spine OPF) ──
    async function renderEpub(zip) {
        // 1. container.xml → chemin de l'OPF
        const containerXml = await readText(zip, 'META-INF/container.xml');
        const opfPath = (containerXml.match(/full-path="([^"]+)"/) || [])[1];
        if (!opfPath) throw new Error('EPUB invalide (container.xml).');
        const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';

        // 2. OPF → manifest (id→href) + spine (ordre)
        const opf = await readText(zip, opfPath);
        const doc = new DOMParser().parseFromString(opf, 'application/xml');
        const manifest = {};
        doc.querySelectorAll('manifest > item').forEach(it => {
            manifest[it.getAttribute('id')] = { href: it.getAttribute('href'), type: it.getAttribute('media-type'), role: it.getAttribute('properties') || '', son: it.getAttribute('media-overlay') || '' };
        });
        const spine = [...doc.querySelectorAll('spine > itemref')]
            .map(ir => manifest[ir.getAttribute('idref')]).filter(m => m && m.href);
        const titleMeta = (opf.match(/<dc:title[^>]*>([^<]+)</) || [])[1];
        // Relu par le DOM : « &amp; » s'affichait tel quel dans la barre.
        const titre = (titleMeta && doc.getElementsByTagNameNS('*', 'title')[0]?.textContent.trim()) || await titreImporte() || 'EPUB';
        titleEl.textContent = titre;
        titrerPourLecteurs(titre);
        const langue = (doc.getElementsByTagNameNS('*', 'language')[0]?.textContent || '').trim();

        if (!spine.length) throw new Error('EPUB sans contenu lisible (spine vide).');

        // 3. Pré-charge les blobs d'images du livre (pour les <img>)
        const imgMap = {};
        for (const k in manifest) {
            const m = manifest[k];
            if (m.type && m.type.startsWith('image/')) {
                try { imgMap[normalize(opfDir + m.href)] = mkUrl(await zip.files[normalize(opfDir + m.href)].async('blob')); }
                catch (e) { window.MH?.err?.('localreader.js', e); }
            }
        }

        // 4. Sélecteur de chapitres
        const sel = /** @type {HTMLSelectElement} */ (document.getElementById('lrChapters'));
        const noms = await nomsDesChapitres(zip, Object.values(manifest), opfDir);
        const nomDe = (i) => noms.get(normalize(opfDir + spine[i].href)) || `Chapitre ${i + 1}`;
        document.getElementById('lrCentre').hidden = false;
        sel.replaceChildren(...spine.map((_, i) => new window.Option(nomDe(i), String(i))));
        sel.addEventListener('change', () => aller(+sel.value));

        body.innerHTML = `<div class="novel-wrap" id="novelWrap">
            <div class="novel-content lr-text" id="lrText"></div>
            <div class="novel-endzone"><button type="button" class="novel-suite" id="lrSuite"><span><small>Chapitre suivant</small><strong></strong></span><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></div>
        </div>`;
        // Celle du livre : césures, et mots gardés (STA-10).
        // Beaucoup de livres laissent « en » par défaut : le texte a le dernier mot (A11-06).
        const annoncee = /^[a-z]{2,3}\b/i.test(langue) ? langue : '';
        const langueLue = () => document.getElementById('lrText').lang || annoncee || 'fr';
        const reglages = window.MHReglagesTexte({ zone: () => document.getElementById('novelWrap') });
        reglages.demarrer();
        const btnReglages = document.getElementById('lrReglages');
        btnReglages.hidden = false;
        btnReglages.addEventListener('click', reglages.basculer);

        // ROM-07 : la même voix que pour un roman en ligne, chapitre après chapitre.
        const rang = (href) => spine.findIndex((x) => x.href === href);
        const voix = window.MHVoix.creer({
            zone: () => document.getElementById('lrText'),
            bouton: 'lrTTS',
            langue: langueLue,
            chapitre: () => ({ id: spine[current].href, titre: nomDe(current) }),
            livre: () => ({ titre }),
            async apres(href) {
                const i = rang(href) + 1, chemin = i && spine[i] && normalize(opfDir + spine[i].href);
                return chemin ? { id: spine[i].href, titre: nomDe(i), textes: window.MHVoix.textes(sanitizeChapter(await readText(zip, chemin), chemin, imgMap)) } : null;
            },
            passerA: (href) => showChapter(rang(href)).then(() => true),
        });
        const btnVoix = document.getElementById('lrTTS');
        btnVoix.hidden = !voix.dispo;
        // FMT-11 : un livre qui porte sa narration se fait entendre par elle, pas par une voix de synthèse.
        const narration = await narrationDe();
        btnVoix.addEventListener('click', narration ? narration.basculer : voix.toggle);
        async function narrationDe() {
            const raconte = (i) => { const t = manifest[spine[i]?.son]; return t && t.href ? normalize(opfDir + t.href) : ''; };
            if (!spine.some((_, i) => raconte(i))) return null;
            try { await window.MH.charger('assets/js/lecture-suivie.js'); } catch (e) { return null; }
            btnVoix.hidden = false;
            btnVoix.title = 'Écouter le livre'; btnVoix.setAttribute('aria-label', 'Écouter le livre');
            const types = new Map(Object.values(manifest).map((m) => [normalize(opfDir + m.href), m.type || '']));
            const conteur = [...doc.getElementsByTagNameNS('*', 'meta')].find((m) => m.getAttribute('property') === 'media:narrator')?.textContent.trim() || '';
            const relatif = (base, chemin) => normalize(base.slice(0, base.lastIndexOf('/') + 1) + decodeURIComponent(chemin));
            return window.MHLectureSuivie.creer({
                livre: id, titre: () => titre, narrateur: conteur.slice(0, 120),
                zone: () => document.getElementById('lrText'), bouton: btnVoix,
                chapitre: () => current, nomDe, passerA: (i) => showChapter(i),
                suivant: (i) => spine.findIndex((_, k) => k > i && raconte(k)),
                async phrasesDe(i) {
                    const chemin = raconte(i);
                    if (!chemin) return [];
                    const table = new DOMParser().parseFromString(await readText(zip, chemin), 'application/xml');
                    return window.MHLectureSuivie.phrases(table, (c) => relatif(chemin, c)).filter((p) => p.texte === normalize(opfDir + decodeURIComponent(spine[i].href)));
                },
                async son(chemin) {
                    const f = zip.files[chemin];
                    if (!f) throw new Error('Fichier manquant : ' + chemin);
                    return new Blob([await f.async('arraybuffer')], { type: /^audio\//.test(types.get(chemin)) ? types.get(chemin) : 'audio/mpeg' });
                },
            });
        }
        /** Le chapitre demandé par un geste : pendant la lecture à voix haute, elle suit. */
        const aller = (i) => (narration?.active() && spine[i] ? narration.changer(i) : voix.active() && spine[i] ? voix.changer(spine[i].href) : showChapter(i));

        // ROM-01 : surligner et annoter un livre importé, comme un roman en ligne.
        // Le chapitre est repéré par son fichier dans l'EPUB, son rang peut bouger.
        const passages = window.MHSurlignages.creer({
            zone: () => document.getElementById('lrText'),
            contexte: () => ({ mangaId: 'fichier:' + id, source: 'fichier', mangaTitle: titre, chapterId: spine[current].href, chapterNum: current + 1, page: pctLu() }),
            nomDe: (n) => { const i = spine.findIndex((x) => x.href === n.chapterId); return i < 0 ? 'Ailleurs dans le livre' : nomDe(i); },
            ouvrir: (n) => { const i = spine.findIndex((x) => x.href === n.chapterId); if (i >= 0) showChapter(i, n.page || 0).then(() => passages.montrer(n.id)); },
            sens: (mot) => motTouche.sens(mot),
            actions: (texte) => [texte.length <= 40 && texte.split(' ').length <= 3 && ['definir', 'Définir', () => motTouche.definir(texte)]],
        });
        // LEC-17 : les dictionnaires ajoutés depuis un roman servent aussi ici.
        const motTouche = window.MHMotTouche.creer({ zone: () => document.getElementById('lrText'), langue: () => langueLue().slice(0, 2).toLowerCase(), passages });
        const btnPassages = document.getElementById('lrPassages');
        btnPassages.hidden = false;
        btnPassages.addEventListener('click', () => passages.ouvrirListe());

        let current = 0, attente;
        const html = document.documentElement;
        const pctLu = () => { const max = html.scrollHeight - html.clientHeight; return max > 0 ? Math.min(100, Math.round((html.scrollTop / max) * 100)) : 100; };
        const allerA = (pct) => window.scrollTo({ top: (pct / 100) * (html.scrollHeight - html.clientHeight), behavior: 'instant' });
        window.MHBarre.effacer({ zone: document.getElementById('novelWrap'), occupe: () => !!document.getElementById('novelSettings') });
        window.addEventListener('scroll', () => {
            const pct = pctLu();
            avancement(pct, pct + ' %');
            clearTimeout(attente);
            attente = setTimeout(() => progSave({ mode: 'epub', chapter: current, total: spine.length, pct }), 500);
        }, { passive: true });

        const showChapter = async (i, pct = 0) => {
            i = Math.max(0, Math.min(spine.length - 1, i));
            current = i;
            clearTimeout(attente);   // la place d'avant ne vaut plus pour ce chapitre
            sel.value = String(i);
            const path = normalize(opfDir + spine[i].href);
            let texte = '';
            try { texte = await readText(zip, path); } catch (e) { texte = '<p>Chapitre illisible.</p>'; }
            const zone = document.getElementById('lrText');
            zone.replaceChildren(sanitizeChapter(texte, path, imgMap));
            window.MH.ecriture.poser(zone, annoncee);
            window.MHNotesBulle?.armer(zone);   // ROM-13
            passages.dessiner();
            const avant = i > 0 && (() => aller(i - 1)), apres = i < spine.length - 1 && (() => aller(i + 1));
            const [btnAvant, btnApres] = ['btnPrevChap', 'btnNextChap'].map((x) => /** @type {HTMLButtonElement} */ (document.getElementById(x)));
            btnAvant.disabled = !avant; btnAvant.onclick = avant || null;
            btnApres.disabled = !apres; btnApres.onclick = apres || null;
            const suite = document.getElementById('lrSuite');
            suite.hidden = !apres;
            suite.onclick = apres || null;
            if (apres) suite.querySelector('strong').textContent = nomDe(i + 1);
            compter();
            pied = window.MHBarre.pied({ quoi: 'Avancement dans le chapitre', prec: avant, suiv: apres, deplacer: allerA });
            document.body.classList.remove('lecteur-nu');
            allerA(pct);
            avancement(pct, pct + ' %');
            progSave({ mode: 'epub', chapter: i, total: spine.length, pct });
        };

        // Navigation clavier (aligné sur chapitre.js/lecture.js) : ← / → changent
        // de chapitre. On ignore quand le focus est dans un champ.
        document.addEventListener('keydown', (e) => {
            // Cette page ne charge pas global.js (MH.toucheIgnoree) : même
            // règle écrite ici — une flèche avec Alt est le « retour » du
            // navigateur, pas un changement de chapitre.
            if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
            // En arabe ou en hébreu, la suite est à gauche.
            const suite = window.MH.ecriture.aRebours(document.getElementById('lrText')) ? 'ArrowLeft' : 'ArrowRight';
            if (/^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); aller(current + (e.key === suite ? 1 : -1)); }
            else if (e.key === 's' || e.key === 'S') reglages.basculer();
            else if (e.key === 'Escape') reglages.fermer();
        });


        const saved = progLoad();
        if (saved && saved.mode === 'epub') await showChapter(saved.chapter, saved.pct || 0);
        else await showChapter(0);
        voix.pret();
        (API.ready || Promise.resolve()).then(() => passages.charger()).then(() => { if (params.get('passage')) passages.montrer(params.get('passage')); });
    }

    /**
     * Les vrais noms des chapitres, lus dans la table du livre : `nav` pour un
     * EPUB 3, `toc.ncx` avant. « Chapitre 14 » ne dit pas où on va.
     * @returns {Promise<Map<string, string>>} chemin du fichier → nom
     */
    async function nomsDesChapitres(zip, articles, opfDir) {
        const noms = new Map();
        const nav = articles.find((a) => /(^|\s)nav(\s|$)/.test(a.role)), ncx = articles.find((a) => /dtbncx/.test(a.type || ''));
        const table = nav || ncx;
        if (!table) return noms;
        try {
            const chemin = normalize(opfDir + table.href), dossier = chemin.slice(0, chemin.lastIndexOf('/') + 1);
            const doc = new DOMParser().parseFromString(await readText(zip, chemin), 'application/xml');
            const poser = (cible, nom) => {
                const cle = normalize(dossier + decodeURIComponent(String(cible || '').split('#')[0]));
                const propre = String(nom || '').replace(/\s+/g, ' ').trim().slice(0, 90);
                // Le premier nom d'un fichier est son titre, les suivants des sous-parties.
                if (propre && !noms.has(cle)) noms.set(cle, propre);
            };
            if (nav) [...doc.getElementsByTagNameNS('*', 'a')].forEach((a) => poser(a.getAttribute('href'), a.textContent));
            else [...doc.getElementsByTagNameNS('*', 'navPoint')].forEach((p) => poser(
                p.getElementsByTagNameNS('*', 'content')[0]?.getAttribute('src'), p.getElementsByTagNameNS('*', 'text')[0]?.textContent));
        } catch (e) { window.MH?.err?.('localreader.js', e); }
        return noms;
    }

    // Nettoie le XHTML d'un chapitre : garde le body, retire scripts, recâble les images
    // ── SEC-24 / SEC-25 : un livre est une donnée, pas une page ──
    // L'ancien nettoyage retirait une liste de balises dangereuses dans le XML,
    // puis réinjectait le résultat par innerHTML — qui le relit comme du HTML.
    // Quatre constructions changent de sens entre les deux lectures (section
    // CDATA, commentaire, instruction de traitement, animation SVG) : un EPUB
    // préparé pour l'essai exécutait du code par chacune d'elles. Un chapitre
    // pouvait aussi rediriger la page et contacter six adresses extérieures
    // (images de fond, vidéos, liens suivis) à la seule ouverture.
    //
    // On ne retire plus ce qui est interdit : on RECOPIE ce qui est permis,
    // nœud par nœud, dans un fragment qui n'est jamais relu comme du texte.
    // Ce qui n'est pas dans la liste n'existe pas : ni script, ni SVG, ni
    // média, ni formulaire, ni ressource extérieure.
    const BALISES_LIVRE = new Set(['p', 'div', 'span', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav',
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'br', 'hr', 'em', 'strong', 'i', 'b', 'u', 's', 'small', 'big', 'sub', 'sup',
        'mark', 'cite', 'q', 'abbr', 'dfn', 'kbd', 'code', 'pre', 'samp', 'var', 'blockquote', 'center',
        'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup', 'col',
        'figure', 'figcaption', 'img', 'a', 'ruby', 'rt', 'rp', 'rb', 'del', 'ins', 'bdi', 'bdo', 'wbr', 'time']);
    // Sans « class » ni « id » bruts : ils rencontreraient ceux de l'interface
    // (un livre avec id="lrNext" aurait pris la place du bouton « Suivant »).
    const ATTRIBUTS_LIVRE = new Set(['title', 'lang', 'dir', 'colspan', 'rowspan', 'alt', 'start', 'reversed', 'scope', 'headers', 'datetime', 'width', 'height']);
    // Déclarations de style qui ne chargent rien et ne recouvrent rien.
    const STYLE_PERMIS = /^(text-align|text-indent|font-style|font-weight|font-variant|text-decoration|vertical-align|white-space|margin(-(top|bottom|left|right))?|padding(-(top|bottom|left|right))?|line-height|letter-spacing|word-spacing|text-transform|font-size|width|max-width|float|clear|display|list-style-type|border(-(top|bottom|left|right))?(-(width|style|color))?|color|background-color)$/i;

    function styleSur(brut) {
        return String(brut || '').split(';').map(d => d.trim()).filter(Boolean).filter(d => {
            const i = d.indexOf(':'); if (i < 1) return false;
            const prop = d.slice(0, i).trim(), val = d.slice(i + 1).trim();
            if (!STYLE_PERMIS.test(prop)) return false;
            if (/^display$/i.test(prop) && !/^(block|inline|inline-block|none|list-item|table|table-row|table-cell)$/i.test(val)) return false;
            return !/url\s*\(|expression|@import|\\|javascript:|var\s*\(/i.test(val);
        }).join('; ');
    }

    function sanitizeChapter(html, chapterPath, imgMap) {
        const dir = chapterPath.includes('/') ? chapterPath.slice(0, chapterPath.lastIndexOf('/') + 1) : '';
        let source = new DOMParser().parseFromString(html, 'application/xhtml+xml');
        // XHTML mal formé : le navigateur rend un document d'erreur. On relit
        // alors en HTML — le résultat passe par la même recopie.
        if (source.getElementsByTagName('parsererror').length) source = new DOMParser().parseFromString(html, 'text/html');
        const racine = source.body || source.documentElement;
        const sortie = document.createDocumentFragment();
        if (!racine) { sortie.append(Object.assign(document.createElement('p'), { textContent: '(vide)' })); return sortie; }

        const recopier = (noeud, parent, profondeur) => {
            if (profondeur > 60) return;
            for (const n of noeud.childNodes) {
                // texte et CDATA deviennent du TEXTE : rien n'y est interprété
                if (n.nodeType === 3 || n.nodeType === 4) { parent.append(document.createTextNode(n.nodeValue)); continue; }
                if (n.nodeType !== 1) continue;                         // commentaires, instructions : ignorés
                const nom = (n.localName || n.nodeName || '').toLowerCase();
                if (nom === 'image' && n.namespaceURI === 'http://www.w3.org/2000/svg') {
                    // couverture en SVG : on n'en garde que l'image
                    const src = n.getAttribute('href') || n.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || '';
                    const url = imgMap[normalize(dir + src)];
                    if (url) { const img = document.createElement('img'); img.src = url; img.alt = ''; parent.append(img); }
                    continue;
                }
                if (nom === 'svg') { recopier(n, parent, profondeur + 1); continue; }
                if (!BALISES_LIVRE.has(nom)) {
                    // une balise inconnue garde son texte, sauf celles dont le contenu n'est pas du texte lisible
                    if (!/^(script|style|title|head|noscript|template|iframe|object|embed|audio|video|source|track|math|select|textarea|button|input|form|meta|link|base)$/.test(nom)) recopier(n, parent, profondeur + 1);
                    continue;
                }
                const el = document.createElement(nom);
                for (const a of n.attributes) {
                    const an = a.localName.toLowerCase();
                    if (ATTRIBUTS_LIVRE.has(an)) el.setAttribute(an, a.value);
                    else if (an === 'style') { const st = styleSur(a.value); if (st) el.setAttribute('style', st); }
                    else if (an === 'id') el.setAttribute('id', 'livre-' + a.value);
                    // ROM-13 : un appel de note marqué par le livre le reste, sous un nom à nous.
                    else if ((an === 'type' && /\bnoteref\b/.test(a.value)) || (an === 'role' && a.value === 'doc-noteref')) el.setAttribute('data-noteref', '');
                }
                if (nom === 'img') {
                    const src = n.getAttribute('src') || '';
                    const url = imgMap[normalize(dir + src)];
                    if (!url) continue;                                 // image hors du livre : jamais chargée
                    el.src = url;
                }
                if (nom === 'a') {
                    const href = (n.getAttribute('href') || '').trim();
                    // Seuls les renvois DANS le chapitre restent des liens. Un lien
                    // vers l'extérieur reste lisible mais ne part nulle part.
                    if (/^#[\w\-.:]+$/.test(href)) el.setAttribute('href', '#livre-' + href.slice(1));
                    else if (/^https?:\/\//i.test(href)) el.setAttribute('title', href);
                }
                parent.append(el);
                recopier(n, el, profondeur + 1);
            }
        };
        recopier(racine, sortie, 0);
        return sortie;
    }

    async function readText(zip, path) {
        const f = zip.files[path] || zip.files[path.replace(/^\//, '')];
        if (!f) throw new Error('Fichier manquant : ' + path);
        return f.async('string');
    }

    // Résout "a/b/../c" → "a/c" (chemins relatifs EPUB)
    function normalize(p) {
        const parts = [];
        p.split('/').forEach(seg => {
            if (seg === '..') parts.pop();
            else if (seg !== '.' && seg !== '') parts.push(seg);
        });
        return parts.join('/');
    }

    function escapeHtml(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
})();
