// import.js — Import de fichiers locaux (EPUB / PDF / CBZ ; CBR, CB7, CBT convertis en CBZ ; texte, Markdown, DOCX en EPUB)
(function () {
    'use strict';

    const TYPE_ICON = { epub: 'book', cbz: 'layers', cbr: 'layers', pdf: 'fileText' };

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('bibliotheque');
        const body = document.getElementById('imBody');
        await (window.API?.ready || Promise.resolve());
        if (!API.isLoggedIn()) {
            // Audit N1 : message honnête (non connecté ≠ serveur en panne)
            body.innerHTML = `<div class="im-empty">${MH.guestNotice()}</div>`;
            return;
        }
        body.innerHTML = `
            <div class="im-drop" id="imDrop">
                <div class="ic" style="color:var(--accent-text, var(--accent))">${MH.icon('upload', 34)}</div>
                <div style="font-size:var(--t-m);color:var(--text);font-weight:600">Glisse un fichier ici, ou clique pour choisir</div>
                <div class="hint">EPUB · PDF · CBZ · CBR · CB7 · CBT · TXT · Markdown · DOCX — jusqu'à 300 Mo</div>
                <input type="file" id="imFile" accept=".epub,.pdf,.cbz,.zip,.cbr,.cb7,.cbt,.txt,.md,.markdown,.docx" multiple hidden>
            </div>
            <div class="im-dossier">
                <button type="button" class="btn btn-ghost btn-sm" id="imChoisirDossier">Importer un dossier entier</button>
                <span class="hint">Les fichiers déjà importés sont passés : relancer le même dossier reprend là où l’import s’était arrêté.</span>
                <input type="file" id="imDossier" webkitdirectory multiple hidden>
            </div>
            <form class="im-adresse" id="imAdresse"${window.INKO_AUTONOME && !window.INKO_HUB ? ' hidden' : ''}>
                <label for="imLien">Ou colle l’adresse d’un fichier</label>
                <div><input type="url" id="imLien" placeholder="https://…/livre.epub" autocomplete="off" required>
                <button class="btn btn-primary">Importer</button></div>
            </form>
            <!-- Audit AMEL-105 : le quota n'était connu qu'au moment du REFUS,
                 après le téléversement complet d'un fichier pouvant peser
                 300 Mo. Il est désormais affiché avant. -->
            <div class="im-quota" id="imQuota" hidden>
                <div class="im-quota-head">
                    <span id="imQuotaTxt"></span>
                    <span id="imQuotaPct" class="im-quota-pct"></span>
                </div>
                <div class="im-quota-bar"><div id="imQuotaFill"></div></div>
            </div>
            <!-- Audit AMEL-103 : file d'attente, un état par fichier -->
            <div class="im-queue" id="imQueue" hidden></div>
            <div class="im-list" id="imList"></div>`;

        const drop = document.getElementById('imDrop');
        const input = document.getElementById('imFile');
        drop.addEventListener('click', () => input.click());
        input.addEventListener('change', () => { handleFiles(input.files); input.value = ''; });
        ['dragover', 'dragenter'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('drag'); }));
        ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('drag'); }));
        // FMT-04 : un dossier déposé est parcouru en entier, sous-dossiers compris.
        drop.addEventListener('drop', async e => handleFiles(await fichiersDeposes(e.dataTransfer)));
        const dossier = document.getElementById('imDossier');
        document.getElementById('imChoisirDossier').addEventListener('click', () => dossier.click());
        dossier.addEventListener('change', () => { handleFiles(dossier.files); dossier.value = ''; });

        document.getElementById('imAdresse').addEventListener('submit', (e) => {
            e.preventDefault();
            const champ = document.getElementById('imLien');
            const adresse = champ.value.trim();
            champ.value = '';
            handleFiles([{ adresse, name: adresse.split(/[?#]/)[0].split('/').pop() || adresse, size: 0 }]);
        });
        // Coller n'importe où : des fichiers partent dans la file, une adresse
        // va dans son champ, où on la relit avant de l'envoyer.
        document.addEventListener('paste', (e) => {
            if (e.target.closest?.('input, textarea')) return;
            const fichiers = [...(e.clipboardData?.files || [])];
            if (fichiers.length) { e.preventDefault(); handleFiles(fichiers); return; }
            const texte = (e.clipboardData?.getData('text/plain') || '').trim();
            const champ = document.getElementById('imLien');
            if (/^https?:\/\/\S+$/i.test(texte) && !champ.form.hidden) { e.preventDefault(); champ.value = texte; champ.focus(); }
        });

        const premiereListe = loadList();
        // PLT-06 : fichiers ouverts avec l'app de bureau (double-clic, glisser).
        window.MH.importerDepuisBureau = () => premiereListe.then(importerDepuisBureau);
        if (window.__TAURI__) window.MH.importerDepuisBureau();
    });

    // ── PLT-06 : fichiers ouverts avec l'app de bureau ───────
    // ouvrir-bureau.js les a mis de côté (chemin et nom). L'app de bureau ne
    // donne leur contenu qu'à ces chemins-là. Ils suivent ensuite le chemin
    // ordinaire de l'import ; s'il n'y en a qu'un, il s'ouvre aussitôt, qu'il
    // vienne d'arriver ou qu'il ait déjà été là.
    const CLE_BUREAU = 'inko_ouvrir_fichiers';
    let enCoursBureau = false;
    async function importerDepuisBureau() {
        const invoke = window.__TAURI__?.core?.invoke;
        if (!invoke || enCoursBureau) return;
        let liste = [];
        try { liste = JSON.parse(sessionStorage.getItem(CLE_BUREAU) || '[]'); } catch (e) { liste = []; }
        sessionStorage.removeItem(CLE_BUREAU);
        if (!Array.isArray(liste) || !liste.length) return;
        enCoursBureau = true;
        try {
            const fichiers = [];
            for (const f of liste) {
                try {
                    const octets = await invoke('lire_fichier', { chemin: f.chemin });
                    fichiers.push(new File([octets], f.nom || f.chemin.split(/[\\/]/).pop()));
                } catch (e) { MH.toast?.(`${f.nom} : ${e.message || e}`, 6000); }
            }
            if (!fichiers.length) return;
            const entrees = await handleFiles(fichiers);
            if (entrees && entrees.length === 1 && entrees[0].id) {
                location.href = `localreader.html?id=${encodeURIComponent(entrees[0].id)}&type=${encodeURIComponent(entrees[0].type)}`;
            }
        } finally { enCoursBureau = false; }
    }

    // ── Dossiers entiers (FMT-04) ────────────────────────────
    const LISIBLE = /\.(epub|pdf|cbz|zip|cbr|cb7|cbt|txt|md|markdown|docx)$/i;
    // FMT-07 : dans un DOSSIER, un .txt ou un .md est presque toujours un
    // « lisez-moi » ou des notes, pas une lecture. On ne les prend que choisis
    // un par un ; un DOCX, lui, entre aussi depuis un dossier.
    const LISIBLE_DOSSIER = /\.(epub|pdf|cbz|zip|cbr|cb7|cbt|docx)$/i;
    // Chemin dans le dossier choisi (« Berserk/Tome 01.cbz ») ou, à défaut, le nom.
    const cheminDe = (f) => f.webkitRelativePath || f.cheminRelatif || f.name;
    const lisible = (f) => (cheminDe(f).includes('/') ? LISIBLE_DOSSIER : LISIBLE).test(f.name);
    // Un fichier déjà importé se reconnaît à son nom et à sa taille d'origine,
    // gardés avec lui (meta.fichier, meta.octets). Relancer un dossier saute
    // donc ce qui est déjà là : c'est la reprise après une coupure.
    const cle = (nom, octets) => String(nom).split('/').pop().toLowerCase() + '|' + (+octets || 0);
    let connus = new Set();
    let connusIds = new Map();   // clé → { id, type } : rouvrir un fichier déjà là (PLT-06)

    async function fichiersDeposes(dt) {
        const entrees = [...(dt.items || [])].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
        if (!entrees.length || !entrees.some(e => e.isDirectory)) return [...(dt.files || [])];
        const sortie = [];
        const lireDossier = (d) => new Promise((resolve) => {
            const lecteur = d.createReader();
            const tout = [];
            const lot = () => lecteur.readEntries((l) => { if (!l.length) resolve(tout); else { tout.push(...l); lot(); } }, () => resolve(tout));
            lot();
        });
        const parcourir = async (e, chemin) => {
            if (e.isFile) {
                const f = await new Promise((resolve) => e.file(resolve, () => resolve(null)));
                if (f) { try { f.cheminRelatif = chemin + f.name; } catch (err) { /* lecture seule */ } sortie.push(f); }
            } else if (e.isDirectory) {
                for (const enfant of await lireDossier(e)) await parcourir(enfant, chemin + e.name + '/');
            }
        };
        for (const e of entrees) await parcourir(e, '');
        return sortie;
    }

    // ── Quota (audit AMEL-105) ───────────────────────────────
    let quota = null;

    function renderQuota() {
        const box = document.getElementById('imQuota');
        if (!box || !quota) return;
        box.hidden = false;
        const pct = quota.total ? Math.min(100, Math.round((quota.utilise / quota.total) * 100)) : 0;
        document.getElementById('imQuotaTxt').textContent =
            `${fmtSize(quota.utilise)} utilisés sur ${fmtSize(quota.total)}`;
        document.getElementById('imQuotaPct').textContent = pct + ' %';
        const fill = document.getElementById('imQuotaFill');
        fill.style.width = pct + '%';
        // Au-delà de 85 %, l'information devient un avertissement : c'est là
        // qu'un import de 300 Mo risque d'être refusé après coup.
        box.classList.toggle('im-quota-warn', pct >= 85);
    }

    function placeRestante() {
        return quota ? Math.max(0, quota.total - quota.utilise) : Infinity;
    }

    // ── File d'attente d'import (audit AMEL-103) ─────────────
    // `multiple` était activé mais l'interface n'affichait qu'une barre unique,
    // sans dire quel fichier était en cours ni ce qui restait. Sur un lot de
    // vingt tomes, on ne savait ni où on en était, ni lequel avait échoué.
    function renderQueue(entrees) {
        const q = document.getElementById('imQueue');
        if (!q) return;
        q.hidden = entrees.length === 0;
        q.innerHTML = entrees.map(e => `
            <div class="im-q-item ${e.etat}">
                <div class="im-q-name" title="${MH.esc(e.nom)}">${MH.esc(e.nom)}</div>
                <div class="im-q-state">${MH.esc(e.message)}</div>
                <div class="im-q-bar"><div style="width:${Math.round(e.pct * 100)}%"></div></div>
            </div>`).join('');
    }

    async function handleFiles(files) {
        let liste = [...files];
        // Un dossier contient aussi des images isolées, des .txt, des .DS_Store :
        // on ne garde que ce qu'Inko sait lire, et on le dit à la fin.
        const horsFormat = liste.filter(f => !f.adresse && !lisible(f)).length;
        if (liste.length > 1) liste = liste.filter(f => f.adresse || lisible(f));
        liste.sort((a, b) => cheminDe(a).localeCompare(cheminDe(b), 'fr', { numeric: true }));
        const vus = new Set();
        const entrees = liste.map(f => {
            const e = { fichier: f, nom: cheminDe(f), pct: 0, etat: 'attente', message: 'En attente',
                origine: { fichier: cheminDe(f).split('/').pop(), octets: f.size || 0 } };
            const k = cle(f.name, f.size);
            if (!f.adresse && f.size && (connus.has(k) || vus.has(k))) {
                e.etat = 'ignore'; e.message = 'Déjà importé'; e.pct = 1;
                Object.assign(e, connusIds.get(k) || {});
            }
            vus.add(k);
            return e;
        });
        if (!entrees.length) { if (horsFormat) MH.toast?.('Aucun fichier lisible ici (EPUB, PDF, CBZ, CBR, CB7, CBT, TXT, Markdown, DOCX).'); return; }

        // Refus AVANT téléversement quand c'est déjà décidable : inutile
        // d'envoyer 300 Mo pour se voir refuser à l'arrivée.
        let prevu = 0;
        for (const e of entrees) {
            if (e.etat === 'ignore') continue;
            if (e.fichier.size > (quota?.maxFichier || Infinity)) {
                e.etat = 'echec';
                e.message = `Trop volumineux (${fmtSize(e.fichier.size)} > ${fmtSize(quota.maxFichier)})`;
                continue;
            }
            if (prevu + e.fichier.size > placeRestante()) {
                e.etat = 'echec';
                e.message = `Quota insuffisant — ${fmtSize(placeRestante() - prevu)} restants`;
                continue;
            }
            prevu += e.fichier.size;
        }
        renderQueue(entrees);

        for (const e of entrees) {
            if (e.etat === 'echec' || e.etat === 'ignore') continue;
            if (e.fichier.adresse) {
                e.etat = 'encours'; e.message = 'Téléchargement…'; renderQueue(entrees);
                try {
                    e.fichier = await API.local.depuisAdresse(e.fichier.adresse);
                    e.nom = e.fichier.name;
                    if (e.fichier.size > placeRestante()) throw new Error(`Quota insuffisant — ${fmtSize(placeRestante())} restants`);
                } catch (err) { e.etat = 'echec'; e.message = err.message || 'Échec'; renderQueue(entrees); continue; }
            }
            // FMT-01 : CBR, CB7 et CBT deviennent un CBZ ici, avant l’envoi.
            if (window.MH.archives?.aConvertir(e.nom)) {
                e.etat = 'encours'; e.message = 'Conversion en CBZ…'; renderQueue(entrees);
                try {
                    e.fichier = await window.MH.archives.versCbz(e.fichier, (p) => {
                        e.message = `Conversion en CBZ… ${Math.round(p * 100)} %`;
                        renderQueue(entrees);
                    });
                    e.nom = e.fichier.name;
                    if (e.fichier.size > placeRestante()) throw new Error(`Quota insuffisant — ${fmtSize(placeRestante())} restants`);
                } catch (err) { e.etat = 'echec'; e.message = err.message || 'Conversion impossible'; renderQueue(entrees); continue; }
            }
            // FMT-07 : texte, Markdown et DOCX deviennent un EPUB ici, avant l'envoi.
            if (window.MH.versEpub?.aConvertir(e.nom)) {
                e.etat = 'encours'; e.message = 'Conversion en EPUB…'; renderQueue(entrees);
                try {
                    e.fichier = await window.MH.versEpub.versEpub(e.fichier);
                    e.nom = e.fichier.name;
                    if (e.fichier.size > placeRestante()) throw new Error(`Quota insuffisant — ${fmtSize(placeRestante())} restants`);
                } catch (err) { e.etat = 'echec'; e.message = err.message || 'Conversion impossible'; renderQueue(entrees); continue; }
            }
            e.etat = 'encours'; e.message = 'Lecture du fichier…'; renderQueue(entrees);
            // Audit AMEL-25 : on lit titre et couverture AVANT d'envoyer, pour
            // que l'entrée arrive déjà nommée et illustrée.
            const meta = await extraireMeta(e.fichier);
            e.message = 'Import…'; renderQueue(entrees);
            try {
                const rep = await API.local.upload(e.fichier, { title: meta.titre || '', cover: meta.cover || null, meta: { ...(meta.meta || {}), ...e.origine } }, (p) => {
                    e.pct = p;
                    e.message = `Import… ${Math.round(p * 100)} %`;
                    renderQueue(entrees);
                });
                e.etat = 'ok'; e.pct = 1; e.message = 'Importé';
                e.id = rep && rep.id;
                e.type = (rep && rep.type) || String(e.nom).split('.').pop().toLowerCase();
                if (quota) { quota.utilise += e.fichier.size; renderQuota(); }
                connus.add(cle(e.origine.fichier, e.origine.octets));
            } catch (err) {
                e.etat = 'echec';
                e.message = err.message || 'Échec';
            }
            renderQueue(entrees);
        }

        const ok = entrees.filter(e => e.etat === 'ok').length;
        const ko = entrees.filter(e => e.etat === 'echec').length;
        const deja = entrees.filter(e => e.etat === 'ignore').length;
        MH.toast?.([`${ok} importé(s)`, deja ? `${deja} déjà là` : '', ko ? `${ko} en échec` : '',
            horsFormat && liste.length ? `${horsFormat} ignoré(s), format non lu` : ''].filter(Boolean).join(' · '), ko || deja ? 6000 : 3500);
        loadList();
        return entrees;
    }

    // ── Titre et couverture extraits du fichier (audit AMEL-25) ──
    // La bibliothèque locale n'affichait qu'une icône de type et un titre
    // déduit du NOM DE FICHIER — « the_hobbit_v2_final.epub ». Les EPUB
    // portent pourtant leur titre et leur couverture, les CBZ leur première
    // planche.
    //
    // L'extraction se fait ICI, chez le client : il décompresse déjà pour lire,
    // le serveur n'a pas à refaire ce travail (ni à ouvrir des archives
    // envoyées par l'utilisateur, ce qui est une surface d'attaque). Le serveur
    // ne fait que VALIDER ce qui arrive.
    //
    // Tout échec est silencieux et sans conséquence : sans vignette, on
    // retombe sur l'icône de type, exactement comme avant.
    const VIGNETTE_LARGEUR = 220;

    async function extraireMeta(file) {
        const nom = file.name.toLowerCase();
        if (typeof JSZip === 'undefined') return {};
        if (!/\.(epub|cbz|zip)$/.test(nom)) return {};       // PDF : pas d'extraction ici
        try {
            const zip = await JSZip.loadAsync(await file.arrayBuffer());
            return /\.epub$/.test(nom) ? await metaEpub(zip) : await metaCbz(zip);
        } catch (e) { return {}; }
    }

    async function metaEpub(zip) {
        const container = zip.file('META-INF/container.xml');
        if (!container) return {};
        const opfPath = ((await container.async('string')).match(/full-path="([^"]+)"/) || [])[1];
        if (!opfPath) return {};
        const opf = await zip.file(opfPath).async('string');
        const dir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
        const doc = new DOMParser().parseFromString(opf, 'application/xml');

        // FMT-03 : série, numéro, auteurs, genres… et un titre qui les utilise.
        const meta = window.MH.metaFichier ? window.MH.metaFichier.opf(opf) : {};
        const titre = window.MH.metaFichier ? window.MH.metaFichier.titre(meta, '')
            : (doc.querySelector('metadata > title, title')?.textContent || '').trim();

        // La couverture se déclare de deux façons selon la version d'EPUB :
        // <meta name="cover" content="id"> (EPUB 2) ou properties="cover-image"
        // (EPUB 3). On essaie les deux, puis on se rabat sur la première image.
        const items = [...doc.querySelectorAll('manifest > item')];
        const parId = doc.querySelector('metadata > meta[name="cover"]')?.getAttribute('content');
        const cible = items.find(i => i.getAttribute('properties')?.includes('cover-image'))
            || items.find(i => i.getAttribute('id') === parId)
            || items.find(i => (i.getAttribute('media-type') || '').startsWith('image/'));
        if (!cible) return { titre, meta };

        const chemin = normaliser(dir + cible.getAttribute('href'));
        const f = zip.file(chemin);
        if (!f) return { titre, meta };
        return { titre, meta, cover: await vignette(await f.async('blob')) };
    }

    async function metaCbz(zip) {
        // Première image dans l'ordre alphabétique : c'est la convention des
        // CBZ, les planches étant nommées 001.jpg, 002.jpg…
        const images = Object.keys(zip.files)
            .filter(n => /\.(jpe?g|png|webp)$/i.test(n) && !zip.files[n].dir)
            .sort();
        // FMT-03 : ComicInfo.xml, s'il y en a un (à la racine, ou dans le seul dossier).
        let meta = {};
        const info = Object.keys(zip.files).find(n => /(^|\/)comicinfo\.xml$/i.test(n));
        if (info && window.MH.metaFichier) {
            try { meta = window.MH.metaFichier.comicInfo(await zip.files[info].async('string')); } catch (e) { meta = {}; }
        }
        const titre = window.MH.metaFichier ? window.MH.metaFichier.titre(meta, '') : '';
        if (!images.length) return { titre, meta };
        return { titre, meta, cover: await vignette(await zip.files[images[0]].async('blob')) };
    }

    function normaliser(p) {
        const out = [];
        for (const seg of String(p).split('/')) {
            if (seg === '.' || seg === '') continue;
            if (seg === '..') out.pop(); else out.push(seg);
        }
        return out.join('/');
    }

    // Réduit à 220 px de large et réencode en WebP : une couverture d'EPUB
    // pèse souvent 1 à 2 Mo, ce qui n'a aucun sens pour une vignette de liste
    // et dépasserait la borne du serveur.
    function vignette(blob) {
        return new Promise((resolve) => {
            const url = URL.createObjectURL(blob);
            const im = new Image();
            im.onload = () => {
                try {
                    const w = Math.min(VIGNETTE_LARGEUR, im.naturalWidth || VIGNETTE_LARGEUR);
                    const h = Math.round(w * (im.naturalHeight / im.naturalWidth)) || w;
                    const c = document.createElement('canvas');
                    c.width = w; c.height = h;
                    c.getContext('2d').drawImage(im, 0, 0, w, h);
                    resolve(c.toDataURL('image/webp', 0.72));
                } catch (e) { resolve(null); }
                finally { URL.revokeObjectURL(url); }
            };
            im.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
            im.src = url;
        });
    }

    // ── Regroupement en séries (audit AMEL-104) ──────────────
    // Chaque fichier devenait une entrée isolée : importer 18 tomes donnait
    // 18 lignes sans lien entre elles. Les noms de fichiers portent pourtant
    // l'information — « Berserk - Tome 03 », « Naruto Vol. 12 », « One Piece T5 ».
    //
    // On regroupe à l'AFFICHAGE seulement : le stockage reste un fichier = une
    // entrée. Un mauvais regroupement n'abîme donc rien, il se corrige en
    // rechargeant la page — au lieu de fusionner des données qu'on ne saurait
    // plus séparer.
    // (`cleSerie` vit dans import-lot.js : le renommage en lot s'en sert aussi.)
    const cleSerie = (titre) => MH.importLot.cleSerie(titre);

    function grouper(items) {
        const series = new Map();
        const seuls = [];
        for (const it of items) {
            // FMT-03 : la série déclarée par le fichier passe avant le nom.
            const m = it.meta || {};
            const rang = parseFloat(m.tome || m.numero);
            const c = m.serie && Number.isFinite(rang) ? { nom: m.serie, tome: rang } : cleSerie(it.title);
            if (!c) { seuls.push(it); continue; }
            const k = c.nom.toLowerCase();
            if (!series.has(k)) series.set(k, { nom: c.nom, tomes: [] });
            series.get(k).tomes.push({ ...it, tome: c.tome });
        }
        // Un seul tome ne fait pas une série : on le laisse en entrée simple,
        // sinon on créerait un groupe pliable pour un unique fichier.
        for (const [k, s] of [...series]) {
            if (s.tomes.length < 2) { seuls.push(...s.tomes); series.delete(k); }
            else s.tomes.sort((a, b) => a.tome - b.tome);
        }
        return { series: [...series.values()], seuls };
    }

    // FMT-02 : la couverture d'un fichier de dossier surveillé est servie par le hub.
    const urlCouverture = (c) => (c && c.startsWith('/api/') ? API.base + c.slice(4) : c);

    function itemHTML(it, compact) {
        return `
            <div class="im-item ${compact ? 'im-item-sub' : ''}" data-id="${it.id}">
                <div class="im-cover" style="color:var(--accent-text, var(--accent))">${it.cover
                    ? `<img src="${MH.esc(urlCouverture(it.cover))}" alt="" loading="lazy" class="im-cover-img">`
                    : MH.icon(TYPE_ICON[it.type] || 'fileText', compact ? 20 : 26)}</div>
                <div class="im-meta">
                    <div class="im-title">${MH.esc(compact && it.tome != null ? `Tome ${it.tome}` : it.title)}</div>
                    ${it.meta && (it.meta.auteurs || it.meta.genres) ? `<div class="im-infos">${MH.esc([(it.meta.auteurs || []).slice(0, 3).join(', '), (it.meta.genres || []).slice(0, 3).join(', ')].filter(Boolean).join(' · '))}</div>` : ''}
                    <div class="im-sub"><span class="tag">${MH.esc(it.type)}</span> · ${fmtSize(it.size)} · ${it.dossier ? 'dossier surveillé' : 'importé le ' + MH.date(it.createdAt)}</div>
                </div>
                <a class="btn btn-primary btn-sm" href="localreader.html?id=${it.id}&type=${MH.esc(it.type)}">Lire</a>
                <button class="btn btn-ghost btn-sm" data-fiche="${it.id}" aria-label="Fiche de ${MH.esc(it.title)}">Fiche</button>
                <button type="button" class="df-plus" data-plus="${it.id}" aria-haspopup="menu" aria-label="Autres actions pour ${MH.esc(it.title)}">${MH.icon('points', 18)}</button>
            </div>`;
    }

    async function loadList() {
        const list = document.getElementById('imList');
        list.innerHTML = `<div class="im-empty"><div class="spinner-inline"></div></div>`;
        let items = [];
        try {
            const r = await API.local.list();
            // La réponse porte désormais { items, quota } (audit AMEL-105).
            // On accepte encore le tableau nu : un client ouvert avant une mise
            // à jour du serveur ne doit pas se retrouver avec une page vide.
            items = Array.isArray(r) ? r : (r.items || []);
            connus = new Set(items.filter(it => it.meta && it.meta.fichier).map(it => cle(it.meta.fichier, it.meta.octets)));
            connusIds = new Map(items.filter(it => it.meta && it.meta.fichier).map(it => [cle(it.meta.fichier, it.meta.octets), { id: it.id, type: it.type }]));
            quota = Array.isArray(r) ? null : (r.quota || null);
        } catch (e) {
            // « Aucun fichier importé » ferait croire les fichiers perdus.
            window.MH?.err?.('import.js', e);
            MH.poserEtatErreur(list, e, { onRetry: () => loadList() });
            return;
        }
        renderQuota();

        if (!items.length) {
            // La zone de dépôt est juste au-dessus : pas de second bouton. Et
            // pas de promesse sur l'endroit où va le fichier : relié à un hub,
            // Inko l'y range (le haut de la page le dit).
            MH.poserEtatVide(list, { icone: 'book', titre: 'Aucun fichier importé', texte: 'Tes fichiers apparaîtront ici, prêts à lire.', densite: 'compact' });
            return;
        }

        const { series, seuls } = grouper(items);
        list.innerHTML =
            `<div class="im-lot-barre"><button type="button" class="btn btn-secondary btn-sm" id="imLot">Exporter ou renommer…</button></div>`
            + series.map(s => `
                <details class="im-serie" open>
                    <summary class="im-serie-head">
                        <span class="im-serie-nom">${MH.esc(s.nom)}</span>
                        <span class="im-serie-count">${s.tomes.length} tomes</span>
                    </summary>
                    ${s.tomes.map(t => itemHTML(t, true)).join('')}
                </details>`).join('')
            + seuls.map(it => itemHTML(it, false)).join('');

        document.getElementById('imLot').addEventListener('click', () => MH.importLot.ouvrir(items, { surChangement: loadList }));
        list.querySelectorAll('[data-fiche]').forEach(b => b.addEventListener('click', () => {
            const it = items.find(x => String(x.id) === b.dataset.fiche);
            if (it) ouvrirFiche(it);
        }));
        list.querySelectorAll('[data-plus]').forEach(b => b.addEventListener('click', () => {
            const it = items.find(x => String(x.id) === b.dataset.plus);
            if (it) menuFichier(b, it);
        }));
    }

    async function menuFichier(btn, it) {
        try { await MH.charger('assets/js/menu-contexte.js'); }
        catch (e) { MH.toastErreur(e); return; }
        const r = btn.getBoundingClientRect();
        MH.menuContexte({
            titre: it.title, x: r.right, y: r.bottom, declencheur: btn,
            entrees: [
                { ico: 'envoi', libelle: 'Envoyer à ma liseuse', act: async () => {   // INT-06
                    try { await MH.charger('assets/js/liseuse.js'); await MH.liseuse.importe(it); } catch (e) { MH.toastErreur(e); }
                } },
                // Un fichier de dossier surveillé reviendrait au prochain passage.
                ...(it.dossier ? [] : [null, { ico: 'corbeille', libelle: 'Supprimer', danger: true, act: () => supprimer(it) }]),
            ],
        });
    }
    async function supprimer(it) {
        if (!await MH.confirm('Supprimer ce fichier importé ?', { danger: true, okText: 'Supprimer', message: it.title })) return;
        try { await API.local.remove(it.id); MH.toast?.('Supprimé'); loadList(); }
        catch (e) { MH.toast?.('Erreur : ' + e.message); }
    }

    // ── Fiche d'un fichier importé (FMT-05) ──────────────────
    // Comme une œuvre en ligne : couverture, titre, série, auteurs, genres,
    // résumé, et des notes à soi. Pré-remplie par ce que le fichier déclarait
    // (FMT-03) ; tout se corrige ici.
    function ouvrirFiche(it) {
        const m = it.meta || {};
        let couverture = it.cover || null;
        const couvertureAvant = couverture;
        const form = document.createElement('form');
        form.className = 'im-fiche';
        form.noValidate = true;
        const champ = (nom, libelle, valeur, { zone = false, aide = '' } = {}) => MH.html`
            <label class="im-fiche-champ"><span>${libelle}</span>
                ${zone ? MH.html`<textarea name="${nom}" class="set-input" rows="4">${valeur || ''}</textarea>`
                    : MH.html`<input name="${nom}" class="set-input" value="${valeur || ''}" autocomplete="off">`}
                ${aide ? MH.html`<small>${aide}</small>` : ''}</label>`;
        form.innerHTML = MH.html`
            <div class="im-fiche-haut">
                <div class="im-fiche-couv" id="imFicheCouv"></div>
                <div class="im-fiche-couv-actions">
                    <button type="button" class="btn btn-ghost btn-sm" data-couv="choisir">Changer la couverture</button>
                    <button type="button" class="btn btn-sm btn-ghost" data-couv="retirer">Retirer</button>
                    <input type="file" accept="image/*" hidden id="imFicheImage">
                </div>
            </div>
            ${champ('title', 'Titre', it.title)}
            <div class="im-fiche-ligne">
                ${champ('serie', 'Série', m.serie)}
                ${champ('tome', 'Tome', m.tome)}
                ${champ('numero', 'Numéro', m.numero)}
            </div>
            ${champ('auteurs', 'Auteurs', (m.auteurs || []).join(', '), { aide: 'Séparés par des virgules.' })}
            ${champ('genres', 'Genres', (m.genres || []).join(', '), { aide: 'Séparés par des virgules.' })}
            ${champ('resume', 'Résumé', m.resume, { zone: true })}
            ${champ('notes', 'Mes notes', m.notes, { zone: true, aide: 'Visibles de toi seul.' })}
            <p class="im-fiche-erreur" role="alert" hidden></p>`;
        const couv = form.querySelector('#imFicheCouv');
        const peindreCouv = () => {
            couv.innerHTML = couverture ? `<img src="${MH.esc(urlCouverture(couverture))}" alt="Couverture">` : MH.icon(TYPE_ICON[it.type] || 'fileText', 32);
            form.querySelector('[data-couv="retirer"]').hidden = !couverture;
        };
        peindreCouv();
        const image = form.querySelector('#imFicheImage');
        form.querySelector('[data-couv="choisir"]').addEventListener('click', () => image.click());
        form.querySelector('[data-couv="retirer"]').addEventListener('click', () => { couverture = null; peindreCouv(); });
        image.addEventListener('change', async () => {
            const f = image.files && image.files[0];
            if (!f) return;
            const v = await vignette(f);
            if (v) { couverture = v; peindreCouv(); } else MH.toast?.('Cette image ne peut pas être lue.');
            image.value = '';
        });

        const erreur = form.querySelector('.im-fiche-erreur');
        let envoi = false;
        const envoyer = async (f) => {
            if (envoi) return;
            const d = Object.fromEntries(new FormData(form));
            const titre = String(d.title || '').trim();
            if (!titre) { erreur.textContent = 'Le titre ne peut pas être vide.'; erreur.hidden = false; form.querySelector('[name="title"]').focus(); return; }
            const listeDe = (v) => String(v || '').split(',').map(x => x.trim()).filter(Boolean);
            // On garde ce que la fiche ne montre pas (langue, année, éditeur…).
            const meta = { ...m, serie: d.serie.trim(), tome: d.tome.trim(), numero: d.numero.trim(),
                auteurs: listeDe(d.auteurs), genres: listeDe(d.genres), resume: d.resume.trim(), notes: d.notes.trim() };
            envoi = true; erreur.hidden = true;
            try {
                await API.local.modifier(it.id, { title: titre, meta, ...(couverture !== couvertureAvant ? { cover: couverture } : {}) });
                f.fermer();
                MH.toast?.('Fiche enregistrée');
                loadList();
            } catch (e) {
                erreur.textContent = e.network ? 'Le hub ne répond pas. Réessaie dans un instant.' : ((e.data && e.data.error) || e.message);
                erreur.hidden = false;
            } finally { envoi = false; }
        };
        const f = MH.feuille({
            titre: 'Fiche du fichier', hauteur: 'edition', contenu: form,
            actions: [{ libelle: 'Annuler', onClick: (x) => x.fermer() }, { libelle: 'Enregistrer', principal: true, onClick: envoyer }],
        });
        form.addEventListener('submit', (e) => { e.preventDefault(); envoyer(f); });
        form.querySelector('[name="title"]').focus();
    }

    function fmtSize(n) {
        n = +n || 0;
        if (n < 1024) return n + ' o';
        if (n < 1048576) return (n / 1024).toFixed(0) + ' Ko';
        if (n < 1073741824) return (n / 1048576).toFixed(1) + ' Mo';
        return (n / 1073741824).toFixed(2) + ' Go';
    }
})();
