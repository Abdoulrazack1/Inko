// lecteur-annexes.js — autour de la lecture : source de secours, autre appareil, partage, marquage, signets, téléchargement
//
// Sorti de chapitre.js (ARC-02). `L` est l'état du lecteur, en LECTURE SEULE :
// ces fonctions le consultent, seul chapitre.js le modifie.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.annexes = function (L) {
    'use strict';

    /** Dit que les planches viennent d'ailleurs, et que la progression ne bouge pas. */
    function annoncerSecours(source, nomSource, motif = 'panne') {
        if (document.getElementById('bandeauSecours')) return;
        const b = document.createElement('div');
        b.id = 'bandeauSecours';
        b.className = 'bandeau-secours';
        b.setAttribute('role', 'status');
        // SRC-08 : la source répond, mais ce chapitre-là n'y a aucune page.
        const pourquoi = motif === 'vide' ? 'n’a pas les pages de ce chapitre' : 'ne répond pas';
        b.innerHTML = `<span>${MH.esc(MH.sourceName?.(source) || source)} ${MH.esc(pourquoi)} : ce chapitre est lu sur <strong>${MH.esc(nomSource)}</strong>. Ta progression reste sur la série d’origine.</span>
            <button type="button" aria-label="Fermer">${MH.icon('fermer', 16)}</button>`;
        b.querySelector('button').addEventListener('click', () => b.remove());
        document.body.appendChild(b);
        setTimeout(() => b.remove(), 12000);   // il couvrait le haut de chaque planche
    }

    // ── Source de secours ──────────────────────────────────
    // Le titre et le numéro du chapitre, depuis ce qui répond encore : la fiche
    // et la liste de la source (une panne d'images les laisse souvent
    // passer), sinon le miroir local de la bibliothèque et la progression.
    async function lireAilleurs(mangaId, chapterId, motif = 'panne') {
        const SS = window.MH?.sourceSecours;
        if (!SS) return null;
        const source = API.sources.current;
        let fiche = null, liste = null, numero = null;
        try { fiche = await API.mangas.get(mangaId); } catch (e) { /* source muette */ }
        try { liste = (await API.mangas.chapters(mangaId, { lang: window.Storage?.getPref('readingLang') || 'fr,en' })).results || null; } catch (e) { /* idem */ }
        numero = liste?.find(c => MH.equipes.contient(c, chapterId))?.chapter ?? null;
        if (numero == null && API.isLoggedIn()) {
            try { const p = (await API.me.progress())[mangaId]; if (p?.chapterId === chapterId) numero = p.chapter; } catch (e) { /* hors ligne */ }
        }
        const titre = fiche?.title || window.Storage?.getCachedLibrary?.()?.favs?.find(f => f.mangaId === mangaId)?.title || null;
        // La source qui vient d'échouer : celle du chapitre, s'il venait d'ailleurs (BIB-09).
        const liens = MH.sourcesLiees, ici = liens.decoder(chapterId);
        const trouve = await SS.chercher({ titre, numero, enPanne: ici ? ici[0] : source, API, MH, liees: [...(ici ? [{ source, id: mangaId }] : []), ...liens.de(source, mangaId)] });
        if (!trouve) return null;
        // Le bandeau est posé APRÈS le rendu (il survit au remplacement du contenu).
        setTimeout(() => annoncerSecours(source, trouve.nomSource, motif), 0);
        return {
            m: fiche || { id: mangaId, title: titre, cover: '', coverThumb: '', tags: [], description: '', status: null, langs: [] },
            chapsData: { results: liste || [{ id: chapterId, chapter: numero }] },
            pagesData: { pages: trouve.pages },
        };
    }

    // ── Reprendre là où l'autre appareil s'est arrêté ────────
    // La progression commune garde la lecture la plus récente, tous appareils
    // confondus — juste pour la fiche. Mais un onglet resté ouvert sur le
    // téléphone, une ligne d'historique, un lien de notification ouvrent un
    // chapitre précis, souvent EN RETARD sur ce qu'on a lu depuis sur le PC,
    // et rien ne le disait. Si un autre appareil est allé plus loin dans
    // cette série, on le propose : une ligne, un bouton, rien d'imposé.
    function autreAppareilEnAvance(positions, ici) {
        const n = (v) => { const x = parseFloat(v); return Number.isFinite(x) ? x : null; };
        const chapIci = n(ici.chapter);
        const recent = Date.now() - 30 * 86400000;
        return positions
            .filter(o => !o.courant && o.at > recent && o.chapterId)
            .filter(o => {
                const c = n(o.chapter);
                if (c === null || chapIci === null) return false;
                return c > chapIci || (o.chapterId === ici.chapterId && o.page > ici.page + 1);
            })
            .sort((a, b) => b.at - a.at)[0] || null;
    }
    async function proposerAutreAppareil() {
        if (!API.isLoggedIn() || !API.me.progressAppareils || window.MH?.isIncognito?.(L.manga?.id)) return;
        let positions;
        try { positions = await API.me.progressAppareils(L.manga.id); } catch (e) { return; }
        const o = autreAppareilEnAvance(positions || [], { chapter: L.currentChap.chapter, chapterId: L.currentChap.id, page: L.currentPage });
        if (!o || document.getElementById('autreAppareil') || document.getElementById('aDeuxPastille')) return;
        const el = document.createElement('div');
        el.id = 'autreAppareil';
        el.className = 'autre-appareil';
        el.setAttribute('role', 'status');
        const quand = MH.relTime ? MH.relTime(new Date(o.at).toISOString()) : '';
        el.innerHTML = `<span class="autre-appareil-texte">Sur <strong>${MH.esc(o.nom || 'un autre appareil')}</strong> : ${MH.esc(MH.unitLabel(o.source || API.sources.current, { short: true }))} ${MH.esc(String(+o.chapter))}, page ${o.page}${quand ? ` · ${MH.esc(quand)}` : ''}</span>
            <a class="btn btn-primary btn-sm" href="${MH.esc(MH.readerHref(L.manga.id, o.chapterId, o.source || API.sources.current, o.page))}">Reprendre là</a>
            <button type="button" class="autre-appareil-fermer" aria-label="Ignorer">${MH.icon('fermer', 16)}</button>`;
        el.querySelector('.autre-appareil-fermer').addEventListener('click', () => el.remove());
        document.body.appendChild(el);
    }

    // ── Partager ce chapitre (audit §9) ──
    function shareChapter() {
        const url = API.lien(`chapitre.html?manga=${encodeURIComponent(L.manga.id)}&chapter=${encodeURIComponent(L.currentChap.id)}&source=${encodeURIComponent(API.sources.current)}`);
        const title = `${L.manga.title} — ${MH.unitLabel(API.sources.current, { short: true })} ${L.currentChap.chapter}`;
        if (navigator.share) {
            navigator.share(url ? { title, url } : { title, text: title }).catch(() => {});
        } else if (navigator.clipboard) {
            navigator.clipboard.writeText(url || title).then(() => MH.toast?.(url ? 'Lien du chapitre copié' : 'Titre copié')).catch(() => MH.toast?.(url || title));
        } else { MH.toast?.(url || title); }
    }

    // ── Marquer comme lu (en masse) ──
    async function bulkMark(items, msg) {
        // Audit BUG-22 : saveProgress() et markChapterRead() respectaient le mode
        // incognito, pas celui-ci. Le bouton « Marquer ce chapitre (et les
        // précédents) » écrivait donc jusqu'à 18 lignes en base alors que l'app
        // affiche « lecture non enregistrée » — et le geste est irréversible
        // sans dépiler les chapitres un à un.
        if (window.MH?.isIncognito?.(L.manga?.id)) {
            MH.toast?.('Mode incognito : rien n\'a été enregistré');
            return;
        }
        if (!API.isLoggedIn()) { MH.toast?.('Connecte-toi pour suivre ta lecture'); return; }
        if (!items.length) return;

        // ── L'annulation ne doit défaire QUE ce que ce geste a fait ──
        //
        // « Marquer jusqu'ici » envoie tous les chapitres précédents, y
        // compris ceux qu'on avait déjà lus il y a des mois. Démarquer
        // l'ensemble effacerait la frontière entre lu et non lu — la donnée
        // la plus longue à reconstituer, et précisément celle qu'une
        // annulation est censée protéger.
        //
        // On relève donc l'état avant d'écrire, et le bandeau ne propose de
        // défaire que les chapitres réellement ajoutés.
        let dejaLus = null;
        try {
            const tout = await API.me.readChapters();
            dejaLus = new Set((tout?.[L.manga.id] || []).map(c => c.chapterId));
        } catch (e) { dejaLus = null; }
        const nouveaux = dejaLus ? items.filter(i => !dejaLus.has(i.chapterId)) : [];

        try { await API.me.markChaptersBulk(L.manga.id, items); }
        catch (e) { MH.toastErreur(e, { quoi: 'Chapitres non marqués.' }); return; }

        // Sans cet état, pas d'annulation proposée : mieux vaut ne rien
        // offrir qu'un bouton qui démarquerait d'anciennes lectures.
        if (!dejaLus || !nouveaux.length) { MH.toast?.(msg); return; }

        // Le bandeau (audit IX.6) plutôt que le toast : lui seul peut porter
        // une action, et il s'ancre au-dessus de la barre d'onglets.
        MH.bandeau?.(msg, {
            action: 'Annuler',
            duree: 5000,        // IX.6 : cinq secondes, le temps de réaliser
            onAction: async () => {
                try {
                    await API.me.unmarkChaptersBulk(L.manga.id, nouveaux.map(c => c.chapterId));
                    MH.bandeau?.(`${nouveaux.length} chapitre(s) remis en non-lu.`);
                } catch (e) { MH.bandeau?.(MH.phraseErreur(e, 'Annulation impossible.')); }
            },
        });
    }
    function markUpToHere() {
        const cur = parseFloat(L.currentChap.chapter);
        const items = L.chapters
            .filter(c => !isNaN(parseFloat(c.chapter)) && parseFloat(c.chapter) <= cur)
            .map(c => ({ chapterId: c.id, chapter: c.chapter }));
        bulkMark(items, `${items.length} chapitre(s) marqué(s) comme lus`);
    }
    function markAllManga() {
        const items = L.chapters.map(c => ({ chapterId: c.id, chapter: c.chapter }));
        bulkMark(items, 'Tout le manga marqué comme lu');
    }

    // ── Signet de page (UserData → onglet Signets de la bibliothèque) ──
    function refreshBookmarkBtn() {
        const btn = document.getElementById('btnBookmark');
        if (!btn || !window.UserData || !L.currentChap) return;
        const on = UserData.hasBookmark(L.manga.id, L.currentChap.id);
        btn.classList.toggle('on', on);
        btn.title = on ? 'Signet posé sur ce chapitre (B)' : 'Ajouter un signet sur cette page (B)';
    }
    // Un signet porte une PHRASE, pas seulement une position : ce qu'on veut
    // retrouver, c'est souvent pourquoi on l'a posé. B (ou le bouton) pose
    // le signet tout de suite — rien n'est perdu si on ne tape rien — et
    // ouvre un champ pour la phrase. Sur un signet existant, le même geste
    // rouvre ce champ, avec de quoi le retirer.
    //
    // La page est envoyée pour de bon : seul le libellé « Page N » partait,
    // le serveur enregistrait donc page = 1 et « Lire » depuis la
    // bibliothèque rouvrait la progression, pas la page marquée.
    function signetCourant() {
        return (UserData.getBookmarks?.() || []).find(b => b.mangaId === L.manga.id && b.chapterId === L.currentChap.id) || null;
    }
    function poserSignet(page, note) {
        UserData.addBookmark({
            mangaId: L.manga.id, source: API.sources.current,
            title: L.manga.title, cover: L.manga.cover || L.manga.coverThumb,
            chapterId: L.currentChap.id, chapterNum: L.currentChap.chapter,
            page, label: 'Page ' + page, note: (note || '').trim().slice(0, 500),
        });
    }
    function toggleBookmark() {
        if (!window.UserData) return;
        const ouvert = document.getElementById('signetPop');
        if (ouvert) { ouvert.remove(); return; }
        let signet = signetCourant();
        const nouveau = !signet;
        if (nouveau) {
            poserSignet(L.currentPage, '');
            signet = signetCourant() || { page: L.currentPage, note: '' };
            MH.toast?.('Signet ajouté — retrouvé dans ta bibliothèque');
        }
        refreshBookmarkBtn();
        ouvrirNoteSignet(signet, nouveau);
    }
    function ouvrirNoteSignet(signet, nouveau) {
        const pop = document.createElement('form');
        pop.id = 'signetPop';
        pop.className = 'signet-pop';
        pop.setAttribute('role', 'dialog');
        pop.setAttribute('aria-label', 'Note du signet');
        const page = Number(signet.page) || L.currentPage;
        pop.innerHTML = `
            <label class="signet-pop-label" for="signetNote">Une phrase pour ce signet <span>(page ${Number(page) || ''}, facultatif)</span></label>
            <input id="signetNote" class="input" maxlength="500" autocomplete="off" placeholder="ex. : la révélation, la case à montrer">
            <div class="signet-pop-actions">
                <button type="submit" class="btn btn-primary btn-sm">Enregistrer</button>
                ${nouveau ? '' : '<button type="button" class="btn btn-ghost btn-sm" id="signetRetirer">Retirer le signet</button>'}
            </div>`;
        pop.querySelector('#signetNote').value = signet.note || '';
        document.body.appendChild(pop);
        const fermerReel = () => { pop.remove(); document.removeEventListener('pointerdown', dehors, true); };
        const fermer = window.MH?.surcouche ? MH.surcouche(fermerReel) : fermerReel;
        const dehors = (e) => { if (!pop.contains(e.target) && !e.target.closest?.('#btnBookmark')) fermer(); };
        document.addEventListener('pointerdown', dehors, true);
        pop.addEventListener('keydown', (e) => {
            e.stopPropagation();   // les raccourcis du lecteur ne s'appliquent pas en tapant
            if (e.key === 'Escape') fermer();
        });
        pop.addEventListener('submit', (e) => {
            e.preventDefault();
            poserSignet(page, pop.querySelector('#signetNote').value);
            fermer();
            MH.toast?.('Signet enregistré');
        });
        pop.querySelector('#signetRetirer')?.addEventListener('click', () => {
            UserData.removeBookmark(L.manga.id, L.currentChap.id);
            fermer();
            refreshBookmarkBtn();
            MH.toast?.('Signet retiré');
        });
        pop.querySelector('#signetNote').focus();
    }

    // ── Téléchargement hors-ligne ──
    function setDlIcon(done) {
        const btn = document.getElementById('btnDownload');
        if (!btn) return;
        btn.innerHTML = done
            ? '<svg class="icone-faite" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M21.8 10A10 10 0 1 1 17 3.3"/><path d="m9 11 3 3L22 4"/></svg>'
            : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>';
        btn.title = done ? 'Téléchargé — cliquer pour supprimer' : 'Télécharger pour lire hors-ligne';
    }
    // Le téléchargement passe par la file : quitter le lecteur ne le perd plus,
    // la page suivante le reprend. Le bouton n'en montre que l'avancement.
    let suivi = '', neSuitPlus = null;
    function montrerFile(btn) {
        const id = L.currentChap?.id, entree = window.DlFile.liste().find((it) => it.chapterId === id);
        if (entree && !entree.bloque) {
            suivi = id;
            const c = window.DlFile.enCours(), part = c && c.chapterId === id && c.total ? c.fait / c.total : 0;
            btn.innerHTML = `<span class="lecteur-pct">${Math.round(part * 100)}%</span>`;
            const etat = window.Downloads.state?.(id);
            btn.title = etat === 'paused' ? 'Reprendre le téléchargement' : etat ? 'Mettre en pause' : 'Dans la file de téléchargement';
            return;
        }
        if (!suivi || suivi !== id) return;
        suivi = '';
        if (entree) { setDlIcon(false); MH.toast?.('Téléchargement impossible. Réessaie, ou regarde la page Téléchargements.', 4000); return; }
        window.Downloads.has(id).then((fait) => {
            if (L.currentChap?.id === id) setDlIcon(fait);
            MH.toast?.(fait ? 'Chapitre téléchargé pour le hors-ligne' : 'Téléchargement annulé');
        });
    }
    async function wireDownloadBtn() {
        const btn = document.getElementById('btnDownload');
        if (!btn) return;
        if (!window.Downloads || !window.DlFile) { btn.hidden = true; return; }
        suivi = '';
        setDlIcon(await window.Downloads.has(L.currentChap.id));
        montrerFile(btn);
        neSuitPlus?.();
        neSuitPlus = window.DlFile.surChangement(() => montrerFile(btn));
        btn.onclick = async () => {
            // Téléchargement en cours : le clic bascule pause ↔ reprise ;
            // le clic droit annule.
            const id = L.currentChap.id, st = window.Downloads.state?.(id);
            if (st === 'running') { window.Downloads.pause(id); montrerFile(btn); MH.toast?.('Téléchargement en pause'); return; }
            if (st === 'paused')  { window.Downloads.resume(id); montrerFile(btn); MH.toast?.('Téléchargement repris'); return; }
            if (await window.Downloads.has(id)) {
                // UX-08 : un appui effaçait le chapitre gardé, sans demander —
                // alors que le bouton annonçait encore « Télécharger ».
                if (!await MH.confirm('Retirer ce chapitre des téléchargements ? Il ne sera plus lisible sans réseau.', { danger: true, okText: 'Retirer' })) return;
                await window.Downloads.remove(id);
                setDlIcon(false); MH.toast?.('Téléchargement supprimé');
                return;
            }
            if (!L.pages.length) { MH.toast?.('Aucune page à télécharger'); return; }
            const entree = window.DlFile.liste().find((it) => it.chapterId === id);
            if (entree?.bloque) { window.DlFile.relancer(id); return; }
            if (!entree) {
                window.DlFile.ajouter([{ mangaId: L.manga.id, chapterId: id, chapterNum: L.currentChap.chapter,
                    mangaTitle: L.manga.title, cover: L.manga.cover || L.manga.coverThumb, source: API.sources.current }]);
                window.DlFile.placer(id, 0);
            }
            if (window.DlFile.enPause()) MH.toast?.('Ajouté à la file de téléchargement, qui est en pause');
            else if (window.DlFile.liste().length > 1) MH.toast?.('Dans la file : ce chapitre passe en premier');
        };
        // Clic droit sur le bouton = annuler le téléchargement
        btn.oncontextmenu = (e) => {
            const id = L.currentChap.id;
            if (window.Downloads.isDownloading?.(id)) { e.preventDefault(); window.Downloads.cancel(id); }
            else if (window.DlFile.liste().some((it) => it.chapterId === id)) { e.preventDefault(); window.DlFile.retirer(id); }
        };
    }

    return { annoncerSecours, lireAilleurs, markAllManga, markUpToHere, proposerAutreAppareil, refreshBookmarkBtn, shareChapter, toggleBookmark, wireDownloadBtn };
};
