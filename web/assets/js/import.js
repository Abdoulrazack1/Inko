// import.js — Import de fichiers locaux (EPUB / PDF / CBZ / M4B / MP3 ; CBR, CB7, CBT convertis en CBZ ; MOBI, AZW3, FB2, texte, Markdown, DOCX en EPUB)
(function () {
    'use strict';

    const { fmtSize } = MH.fichiersListe;
    let vue = null;   // la liste affichée (fichiers-liste.js)
    let presents = [];

    // Le rayon de la page vide : un dos par format lu. Nom, teinte, largeur, hauteur.
    /** @type {[string, number, number, number][]} */
    const DOS = [['EPUB', 250, 46, 196], ['CBZ', 25, 34, 172], ['PDF', 145, 54, 208], ['MOBI', 310, 32, 164], ['AZW3', 80, 40, 188], ['CBR', 195, 34, 176], ['DOCX', 275, 44, 200], ['FB2', 350, 32, 168], ['M4B', 50, 44, 190]];

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('bibliotheque');
        const body = document.getElementById('imBody');
        await (window.API?.ready || Promise.resolve());
        if (!API.isLoggedIn()) {
            // Audit N1 : message honnête (non connecté ≠ serveur en panne)
            body.innerHTML = `<div class="im-empty">${MH.guestNotice()}</div>`;
            return;
        }
        body.innerHTML = MH.html`
            <div class="im-haut">
            <div id="imReprise"></div>
            <section class="im-drop" id="imDrop" aria-label="Ajouter des fichiers">
                <span class="im-drop-ico" aria-hidden="true">${MH.brut(MH.icon('upload', 28))}</span>
                <div class="im-drop-texte">
                    <strong><span class="im-souris">Dépose tes fichiers sur cette page</span><span class="im-doigt">Ajoute tes livres et tes mangas</span></strong>
                    <small>Livres : EPUB, PDF, MOBI, AZW3, FB2, DOCX, Markdown, TXT.<br>Mangas : CBZ, CBR, CB7, CBT. Jusqu’à 300\u00a0Mo.<br>Livres audio : M4B, M4A, MP3. Jusqu’à 1\u00a0Go.</small>
                </div>
                <div class="im-drop-gestes">
                    <button type="button" class="btn btn-primary" id="imChoisir">Choisir des fichiers</button>
                    <button type="button" class="btn btn-ghost" id="imChoisirDossier">Un dossier</button>
                    <button type="button" class="btn btn-ghost" id="imParAdresse" aria-expanded="false" aria-controls="imAdresse">Une adresse</button>
                    <a class="btn btn-ghost" href="ecouter.html">Livres audio gratuits</a>
                </div>
                <input type="file" id="imFile" accept=".epub,.pdf,.cbz,.zip,.cbr,.cb7,.cbt,.mobi,.azw,.azw3,.prc,.fb2,.fbz,.txt,.md,.markdown,.docx,.m4b,.m4a,.mp3,application/x-mobipocket-ebook,application/vnd.amazon.ebook,application/x-fictionbook+xml" multiple hidden>
                <input type="file" id="imDossier" webkitdirectory multiple hidden>
                <form class="im-adresse" id="imAdresse" hidden>
                    <label for="imLien">Adresse du fichier</label>
                    <div><input type="url" class="champ" id="imLien" placeholder="https://…/livre.epub" autocomplete="off" required>
                    <button class="btn btn-secondary">Importer</button></div>
                </form>
                <ul class="im-rayon" aria-hidden="true">${DOS.map(([nom, teinte, l, h]) => MH.html`<li style="--livre-h:${teinte};--large:${l}px;--haut:${h}px">${nom}</li>`)}<li class="im-place">${MH.brut(MH.icon('plus', 20))}</li></ul>
            </section>
            </div>
            <nav class="im-chemins" aria-label="D’autres façons de remplir ta bibliothèque">
                <a class="chemin" href="parametres.html#btnImportListe"><span class="chemin-ico" aria-hidden="true">${MH.brut(MH.icon('envoi', 22))}</span><span class="chemin-texte"><b>Reprendre ta liste</b><small>MyAnimeList, AniList, Mihon, Goodreads…</small></span></a>
                <a class="chemin" href="sources.html"><span class="chemin-ico" aria-hidden="true">${MH.brut(MH.icon('globe', 22))}</span><span class="chemin-texte"><b>Des livres libres de droits</b><small>Des milliers de classiques, sans rien importer.</small></span></a>
                <a class="chemin" href="aide.html#lire-mes-propres-fichiers"><span class="chemin-ico" aria-hidden="true">${MH.brut(MH.icon('fileText', 22))}</span><span class="chemin-texte"><b>Comment ça marche ?</b><small>Dossiers entiers, séries, formats.</small></span></a>
            </nav>
            <!-- Audit AMEL-103 : file d'attente, un état par fichier -->
            <section class="im-queue" id="imQueue" aria-label="Import en cours" hidden></section>
            <div class="im-list" id="imList"></div>`;
        // Sur la page entière, menu et en-tête compris.
        document.body.insertAdjacentHTML('beforeend', '<div class="im-voile" aria-hidden="true"><p class="signe-genre" data-signe="本" style="--genre-h:85">Dépose pour ajouter à tes fichiers</p></div>');

        const input = document.getElementById('imFile');
        document.getElementById('imChoisir').addEventListener('click', () => input.click());
        input.addEventListener('change', () => { handleFiles(input.files); input.value = ''; });
        // Toute la page accepte un dépôt : à côté de la zone, le navigateur
        // quittait Inko pour ouvrir le fichier.
        const survol = (oui) => document.body.classList.toggle('im-depot', oui);
        const avecFichiers = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
        document.addEventListener('dragover', (e) => { if (avecFichiers(e)) { e.preventDefault(); survol(true); } });
        document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) survol(false); });
        document.addEventListener('drop', async (e) => {
            if (!avecFichiers(e)) return;
            e.preventDefault(); survol(false);
            // FMT-04 : un dossier déposé est parcouru en entier, sous-dossiers compris.
            handleFiles(await fichiersDeposes(e.dataTransfer));
        });
        const dossier = document.getElementById('imDossier');
        document.getElementById('imChoisirDossier').addEventListener('click', () => dossier.click());
        dossier.addEventListener('change', () => { handleFiles(dossier.files); dossier.value = ''; });
        const montrerAdresse = (oui) => {
            document.getElementById('imAdresse').hidden = !oui;
            document.getElementById('imParAdresse').setAttribute('aria-expanded', String(oui));
            if (oui) document.getElementById('imLien').focus();
        };
        document.getElementById('imParAdresse').addEventListener('click', () => montrerAdresse(document.getElementById('imAdresse').hidden));
        document.getElementById('imQueue').addEventListener('click', (e) => {
            if (/** @type {HTMLElement} */ (e.target).closest('#imQFermer')) renderQueue([]);
        });
        vue = MH.fichiersListe.creer({ zone: document.getElementById('imList'), reprise: document.getElementById('imReprise'), actions: { fiche: ouvrirFiche, supprimer, recharger: () => loadList() } });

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
            if (/^https?:\/\/\S+$/i.test(texte)) { e.preventDefault(); champ.value = texte; montrerAdresse(true); }
        });

        const premiereListe = loadList();
        // PLT-06 : fichiers ouverts avec l'app de bureau (double-clic, glisser).
        window.MH.importerDepuisBureau = () => premiereListe.then(importerDepuisBureau);
        if (window.__TAURI__) window.MH.importerDepuisBureau();
        premiereListe.then(importerDepuisFiche);
        // MOB-23 : fichiers ouverts ou partagés depuis une autre application Android.
        if (window.INKO_NATIF?.dansApp && window.INKO_NATIF.fichiersRecus) {
            window.MH.importerRecus = () => premiereListe.then(importerRecus);
            window.MH.importerRecus();
        }
    });

    /** Un livre choisi sur sa fiche (serie-fichiers.js) : la source le donne, la file l'importe. */
    function importerDepuisFiche() {
        let l = null;
        try { l = JSON.parse(sessionStorage.getItem('inko_livre_a_importer') || 'null'); } catch (e) { /* rien à importer */ }
        sessionStorage.removeItem('inko_livre_a_importer');
        if (!l || !l.source || !l.id || !l.fichier) return;
        const nom = String(l.nom || 'livre');
        handleFiles([{ adresse: nom, name: nom, size: 0, prendre: (dire) => API.mangas.fichier(l.source, l.id, l.fichier, nom, dire) }]);
    }

    // ── Fichiers venus d'ailleurs (PLT-06, MOB-23) ───────────
    // Ils suivent le chemin ordinaire de l'import ; s'il n'y en a qu'un, il
    // s'ouvre aussitôt, qu'il vienne d'arriver ou qu'il ait déjà été là.
    // `prendre` rend la liste, `lire` transforme une entrée en File.
    let enCoursAilleurs = false;
    async function importerAilleurs(prendre, lire) {
        if (enCoursAilleurs) return;
        enCoursAilleurs = true;
        try {
            // Un autre livre a pu arriver pendant l'import du premier.
            for (let liste = await prendre(); liste.length; liste = await prendre()) {
                const fichiers = [];
                for (const f of liste) {
                    try { fichiers.push(await lire(f)); }
                    catch (e) { MH.toast?.(`${f.nom} : ${e.message || e}`, 6000); }
                }
                if (!fichiers.length) continue;
                const entrees = await handleFiles(fichiers);
                if (entrees && entrees.length === 1 && entrees[0].id) {
                    location.href = API.local.lien(entrees[0].id, entrees[0].type);
                    return;
                }
            }
        } catch (e) { MH.err?.('import.js', e); } finally { enCoursAilleurs = false; }
    }

    // ouvrir-bureau.js les a mis de côté (chemin et nom). L'app de bureau ne
    // donne leur contenu qu'à ces chemins-là.
    const CLE_BUREAU = 'inko_ouvrir_fichiers';
    async function importerDepuisBureau() {
        const invoke = window.__TAURI__?.core?.invoke;
        if (!invoke) return;
        await importerAilleurs(async () => {
            let liste = [];
            try { liste = JSON.parse(sessionStorage.getItem(CLE_BUREAU) || '[]'); } catch (e) { liste = []; }
            sessionStorage.removeItem(CLE_BUREAU);
            return Array.isArray(liste) ? liste : [];
        }, async (f) => {
            const lu = await invoke('lire_fichier', { chemin: f.chemin });
            const octets = Array.isArray(lu) ? new Uint8Array(lu) : lu;   // le canal de repli de Tauri rend une liste
            return new File([octets], f.nom || f.chemin.split(/[\\/]/).pop());
        });
    }

    const RECU_MAX = 1024 * 1024 * 1024;   // la limite annoncée d'un livre audio
    async function importerRecus() {
        const recus = window.INKO_NATIF.fichiersRecus;
        await importerAilleurs(recus.prendre, async (f) => {
            // Refusé avant d'être lu : « Partager » propose Inko pour n'importe quel fichier.
            if (!LISIBLE.test(f.nom)) throw new Error('Inko ne sait pas lire ce format.');
            if (f.taille > RECU_MAX) throw new Error(`Trop volumineux (${fmtSize(f.taille)} > ${fmtSize(RECU_MAX)})`);
            return recus.lire(f);
        });
    }

    // ── Dossiers entiers (FMT-04) ────────────────────────────
    const LISIBLE = /\.(epub|pdf|cbz|zip|cbr|cb7|cbt|mobi|azw3?|prc|fb2|fbz|txt|md|markdown|docx|m4b|m4a|mp3)$/i;
    // FMT-07 : dans un DOSSIER, un .txt ou un .md est presque toujours un
    // « lisez-moi » ou des notes, pas une lecture. On ne les prend que choisis
    // un par un ; un DOCX, lui, entre aussi depuis un dossier.
    const LISIBLE_DOSSIER = /\.(epub|pdf|cbz|zip|cbr|cb7|cbt|mobi|azw3?|prc|fb2|fbz|docx|m4b|m4a|mp3)$/i;
    const AUDIO = /\.(m4b|m4a|mp3)$/i;   // FMT-08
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
        if (q.hidden) return;
        const faits = entrees.filter(e => e.etat !== 'attente' && e.etat !== 'encours').length, fini = faits === entrees.length;
        const total = entrees.reduce((n, e) => n + (e.etat === 'attente' ? 0 : e.etat === 'encours' ? e.pct : 1), 0) / entrees.length;
        const haut = q.querySelector('.im-q-liste')?.scrollTop || 0;
        q.innerHTML = MH.html`
            <div class="im-q-tete"><h2 role="status">${fini ? 'Import terminé' : `Import de ${entrees.length} fichier${entrees.length > 1 ? 's' : ''}`}</h2>
                ${fini ? MH.html`<button type="button" class="btn btn-ghost btn-sm" id="imQFermer">Masquer</button>` : MH.html`<span>${`${faits} sur ${entrees.length}`}</span>`}</div>
            ${fini ? '' : MH.html`<div class="im-q-bar"><i style="--part:${Math.round(total * 100)}%"></i></div>`}
            <ul class="im-q-liste">${entrees.map(e => MH.html`<li class="${`im-q-item ${e.etat}`}">
                <span class="im-q-name" title="${e.nom}">${e.nom}</span><span class="im-q-state">${e.message}</span></li>`)}</ul>`;
        q.querySelector('.im-q-liste').scrollTop = haut;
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
        if (!entrees.length) { if (horsFormat) MH.toast?.('Aucun livre ni manga qu’Inko sache lire ici.'); return; }

        // Refus AVANT téléversement quand c'est déjà décidable : inutile
        // d'envoyer 300 Mo pour se voir refuser à l'arrivée.
        let prevu = 0;
        for (const e of entrees) {
            if (e.etat === 'ignore') continue;
            const max = (AUDIO.test(e.fichier.name || '') && quota?.maxAudio) || quota?.maxFichier || Infinity;
            if (e.fichier.size > max) {
                e.etat = 'echec';
                e.message = `Trop volumineux (${fmtSize(e.fichier.size)} > ${fmtSize(max)})`;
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
                    const dire = (p) => { e.message = `Téléchargement… ${Math.round(p * 100)} %`; renderQueue(entrees); };
                    e.fichier = await (e.fichier.prendre ? e.fichier.prendre(dire) : API.local.depuisAdresse(e.fichier.adresse, dire));
                    e.nom = e.fichier.name;
                    // Son poids n'est connu qu'ici : c'est maintenant qu'on reconnaît un livre déjà là.
                    e.origine = { fichier: e.nom, octets: e.fichier.size };
                    const k = cle(e.nom, e.fichier.size);
                    if (connus.has(k)) { e.etat = 'ignore'; e.message = 'Déjà importé'; e.pct = 1; Object.assign(e, connusIds.get(k) || {}); renderQueue(entrees); continue; }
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
            // FMT-06, FMT-07 : MOBI, AZW3, FB2, texte, Markdown et DOCX deviennent un EPUB ici, avant l'envoi.
            const convertisseur = [window.MH.livreVersEpub, window.MH.versEpub].find((c) => c?.aConvertir(e.nom));
            if (convertisseur) {
                e.etat = 'encours'; e.message = 'Conversion en EPUB…'; renderQueue(entrees);
                try {
                    e.fichier = await convertisseur.versEpub(e.fichier);
                    e.nom = e.fichier.name;
                    if (e.fichier.size > placeRestante()) throw new Error(`Quota insuffisant — ${fmtSize(placeRestante())} restants`);
                } catch (err) { e.etat = 'echec'; e.message = err.message || 'Conversion impossible'; renderQueue(entrees); continue; }
            }
            e.etat = 'encours'; e.message = 'Lecture du fichier…'; renderQueue(entrees);
            // Audit AMEL-25 : on lit titre et couverture AVANT d'envoyer, pour
            // que l'entrée arrive déjà nommée et illustrée.
            const meta = await extraireMeta(e.fichier, cheminDe(e.fichier));
            // MOB-15 : annoncé « importé », puis refusé à l'ouverture.
            if (meta.abime) { e.etat = 'echec'; e.message = 'Fichier abîmé ou incomplet'; renderQueue(entrees); continue; }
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
                if (quota) quota.utilise += e.fichier.size;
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

    // Les plaintes de JSZip devant un fichier coupé ou qui n'est pas un ZIP. Une
    // autre erreur (mémoire, lecture) ne dit rien du fichier : on l'importe.
    const ZIP_CASSE = /zip file|end of data|corrupted|encrypted/i;

    async function extraireMeta(file, chemin) {
        const nom = file.name.toLowerCase();
        if (AUDIO.test(nom)) return metaAudio(file, chemin);
        if (typeof JSZip === 'undefined') return {};
        // PDF : pas d'extraction ici, mais un vrai PDF porte son nom et au moins un objet.
        if (/\.pdf$/.test(nom)) return /%PDF-[\s\S]*?\bobj\b/.test(new TextDecoder('latin1').decode(await file.slice(0, 1 << 20).arrayBuffer())) ? {} : { abime: true };
        if (!/\.(epub|cbz|zip)$/.test(nom)) return {};
        try {
            const zip = await JSZip.loadAsync(await file.arrayBuffer());
            if (/\.epub$/.test(nom) ? !zip.file('META-INF/container.xml') : !zip.file(/\.(jpe?g|png|webp|gif|avif|bmp)$/i).length) return { abime: true };
            return /\.epub$/.test(nom) ? await metaEpub(zip) : await metaCbz(zip);
        } catch (e) { return ZIP_CASSE.test(e?.message || '') ? { abime: true } : {}; }
    }

    /** Titre, auteur, lecteur, durée et couverture d'un livre audio (FMT-08) ; le dossier nomme un livre en parties. */
    async function metaAudio(file, chemin) {
        try {
            await MH.charger('assets/js/audio-livre.js');
            const a = await MH.audioLivre.lireBlob(file, { image: true }), meta = MH.audioLivre.fiche(a, chemin);
            const cover = a.pochette?.octets ? await vignette(new Blob([a.pochette.octets], { type: a.pochette.mime })) : null;
            const titre = meta.piste ? `${meta.serie} — ${meta.titre}` : MH.metaFichier.titre(meta, '');
            return { titre, meta: { ...meta, ...(a.pochette ? { pochette: true } : {}) }, cover };
        } catch (e) { MH.err('import.js', e); return {}; }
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

    async function loadList() {
        const list = document.getElementById('imList');
        if (!list.firstElementChild) list.innerHTML = '<div class="im-empty"><div class="spinner-inline"></div></div>';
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
        presents = items;
        document.getElementById('imDrop').classList.toggle('vide', !items.length);
        document.body.classList.toggle('im-rien-encore', !items.length);
        document.getElementById('imChoisir').classList.toggle('btn-primary', !items.length);
        document.getElementById('imChoisir').classList.toggle('btn-secondary', !!items.length);
        // Rien à montrer : la zone d'ajout prend la place, avec le geste à faire.
        if (!items.length) { list.innerHTML = ''; vue.peindre([], quota); return; }
        vue.peindre(items, quota);
    }

    async function supprimer(it, livre) {
        const tous = livre ? livre.tomes : [it];
        const oui = await (livre ? MH.confirm('Supprimer ce livre audio ?', { danger: true, okText: 'Supprimer', message: `${livre.nom} · ${tous.length} parties` })
            : MH.confirm('Supprimer ce fichier importé ?', { danger: true, okText: 'Supprimer', message: it.title }));
        if (!oui) return;
        try { for (const t of tous) await API.local.remove(t.id); MH.toast?.('Supprimé'); loadList(); }
        catch (e) { MH.toastErreur(e, { quoi: 'Suppression impossible.' }); }
    }

    // ── Fiche d'un fichier importé (FMT-05, FMT-09) : fiche-fichier.js ──
    async function ouvrirFiche(it) {
        try { await MH.charger('assets/js/fiche-fichier.js'); }
        catch (e) { window.MH?.err?.('import.js', e); MH.toast?.('La fiche ne s’est pas ouverte. Réessaie dans un instant.'); return; }
        const serie = MH.fichiersListe.grouper(presents).series.find((s) => s.tomes.some((t) => t.id === it.id));
        MH.ficheFichier.ouvrir(it, { vignette, recharger: loadList, freres: serie ? serie.tomes.filter((t) => t.id !== it.id) : [] });
    }
})();
