// ============================================================
// notes-ui.js — Composeur de notes de lecture (journal)
// ------------------------------------------------------------
// Panneau réutilisable ouvert depuis les lecteurs (manga & roman).
// Capture le contexte (série / chapitre / page), liste les notes du
// chapitre courant, permet d'ajouter / éditer / supprimer.
// Expose window.NotesUI.
// ============================================================
(function () {
    'use strict';
    /**
     * Où une note a été prise, dit dans l'unité de son lecteur.
     *
     * Le champ `page` d'une note ne veut pas dire la même chose des deux
     * côtés : un NUMÉRO de planche pour le lecteur d'images, un POURCENTAGE
     * de défilement pour celui de romans — c'est déjà ce que la progression
     * et `?page=` y transportent. Trois endroits l'écrivaient « page 53 »
     * sans distinction : sur un roman, ça désigne une page qui n'existe pas.
     */
    window.MH.notePosLabel = function (source, page, opts) {
        if (page == null || page === '') return '';
        const o = opts || {};
        if (window.MH.isNovelSource(source)) return `${Math.round(Number(page))} %`;
        return (o.short ? 'p.' : 'page') + ' ' + page;
    };

    /** UX-01 : une note supprimée se recrée à l'identique (date d'origine et
     *  épingle comprises). Rend la nouvelle note. */
    window.MH.recreerNote = async function (n) {
        const r = await window.API.me.addNote({
            mangaId: n.mangaId, source: n.source, mangaTitle: n.mangaTitle, cover: n.cover,
            chapterId: n.chapterId, chapterNum: n.chapterNum, page: n.page,
            body: n.body, mood: n.mood, kind: n.kind, couleur: n.couleur, createdAt: n.createdAt, image: n.donneesImage,
        });
        const nouvelle = r && r.note;
        if (nouvelle && n.pinned) {
            try { await window.API.me.updateNote(nouvelle.id, { pinned: true }); nouvelle.pinned = true; }
            catch (e) { window.MH?.err?.('global.js', e); }
        }
        return nouvelle || null;
    };

    let dernieresNotes = [];   // dernière liste affichée : de quoi recréer une note supprimée (UX-01)

    // Étiquettes d'humeur en TEXTE (pas d'emoji), et la couleur du thème qui les écrit.
    const MOODS = [
        ['love', 'Coup de cœur', 'var(--red-text)'],
        ['wow', 'Waouh', 'var(--accent-text)'],
        ['laugh', 'Drôle', 'var(--amber-text)'],
        ['cry', 'Émouvant', 'var(--blue-text)'],
        ['angry', 'Rageant', 'var(--red-text)'],
        ['fear', 'Stressant', 'var(--blue-text)'],
        ['think', 'Intrigant', 'var(--green-text)'],
        ['meh', 'Mitigé', 'var(--text2)'],
    ];
    const moodLabel = (m) => (MOODS.find(x => x[0] === m) || [])[1] || '';
    const moodColor = (m) => (MOODS.find(x => x[0] === m) || [])[2] || 'var(--accent)';

    const esc = (s) => window.MH?.esc ? MH.esc(s) : String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    // STA-08 : l'image d'une note, dans son module chargé à la première ouverture.
    let image = null;
    async function preparerImage() {
        await MH.charger('assets/js/notes-image.js');
        if (image) return;
        image = window.MHNotesImage.champ();
        root.querySelector('.notes-actions').before(image.el);
        image.ecouterColler(root.querySelector('#notesText'));
    }

    let root = null, ctx = null, editingId = null, selectedMood = null;

    function ensureRoot() {
        if (root) return root;
        root = document.createElement('div');
        root.className = 'notes-ui';
        root.innerHTML = `
            <div class="notes-backdrop" data-close></div>
            <aside class="notes-panel" role="dialog" aria-modal="true" aria-label="Notes de lecture">
                <header class="notes-head">
                    <div>
                        <div class="notes-title">Notes de lecture</div>
                        <div class="notes-ctx" id="notesCtx"></div>
                    </div>
                    <button class="notes-x" data-close aria-label="Fermer">${MH.icon('fermer', 16)}</button>
                </header>
                <div class="notes-list" id="notesList"></div>
                <form class="notes-composer" id="notesComposer">
                    <div class="notes-moods" id="notesMoods">
                        ${MOODS.map(m => `<button type="button" class="notes-mood" data-mood="${m[0]}" style="--mc:${m[2]}">${m[1]}</button>`).join('')}
                    </div>
                    <textarea id="notesText" class="notes-text" rows="3" maxlength="5000" placeholder="Qu'est-ce que tu ressens à cet instant de l'histoire ?"></textarea>
                    <div class="notes-actions">
                        <span class="notes-count" id="notesCharCount"></span>
                        <button type="button" class="btn btn-ghost btn-sm" id="notesCancelEdit" hidden>Annuler</button>
                        <button type="submit" class="btn btn-primary btn-sm" id="notesSave">Enregistrer</button>
                    </div>
                </form>
            </aside>`;
        document.body.appendChild(root);

        root.querySelectorAll('[data-close]').forEach(el => el.addEventListener('click', close));
        root.querySelector('#notesMoods').addEventListener('click', (e) => {
            const b = e.target.closest('.notes-mood'); if (!b) return;
            const m = b.dataset.mood;
            selectedMood = selectedMood === m ? null : m;
            paintMoods();
        });
        const ta = root.querySelector('#notesText');
        ta.addEventListener('input', () => {
            const n = ta.value.length;
            root.querySelector('#notesCharCount').textContent = n ? `${n}/5000` : '';
        });
        root.querySelector('#notesComposer').addEventListener('submit', onSubmit);
        root.querySelector('#notesCancelEdit').addEventListener('click', resetComposer);
        return root;
    }

    function paintMoods() {
        root.querySelectorAll('.notes-mood').forEach(b => b.classList.toggle('on', b.dataset.mood === selectedMood));
    }

    function ctxLabel() {
        if (!ctx) return '';
        const parts = [];
        if (ctx.mangaTitle) parts.push(ctx.mangaTitle);
        if (ctx.chapterNum != null) {
            const unit = window.MH?.unitLabel ? MH.unitLabel(ctx.source, { short: true }) : 'Chap.';
            parts.push(`${unit} ${ctx.chapterNum}`);
        }
        // Dans un roman, la position est un pourcentage : « 40 % », pas « page 40 ».
        if (ctx.page != null) parts.push(MH.notePosLabel(ctx.source, ctx.page));
        return parts.join(' · ');
    }

    async function loadList() {
        const el = root.querySelector('#notesList');
        el.innerHTML = `<div class="notes-empty"><span class="spinner-inline"></span></div>`;
        let notes = [];
        try { await preparerImage(); notes = (await API.me.notes({ manga: ctx.mangaId })).notes || []; dernieresNotes = notes; }
        catch (e) {
            // Taxonomie P1.6 : dire ce qui se passe, et proposer une sortie.
            // Le motif remplacé (« Erreur : <message> » en rouge) donnait un
            // code technique et aucun geste possible.
            if (window.MH?.poserEtatVide && window.MH?.messageErreur) {
                MH.poserEtatErreur(el, e, { onRetry: () => loadList() });
            } else {
                // Sans global.js, on n'a pas la taxonomie — mais on peut au
                // moins ne pas laisser l'utilisateur sans rien à faire.
                el.innerHTML = '<div class="notes-empty">Impossible de charger tes notes. '
                    + '<button type="button" class="btn btn-ghost btn-sm" data-notes-retry>Réessayer</button></div>';
                el.querySelector('[data-notes-retry]')?.addEventListener('click', () => loadList());
            }
            return;
        }
        // Notes de CE chapitre en tête, puis le reste de la série
        const here = notes.filter(n => ctx.chapterId && n.chapterId === ctx.chapterId);
        const rest = notes.filter(n => !ctx.chapterId || n.chapterId !== ctx.chapterId);
        if (!notes.length) {
            MH.poserEtatVide(el, {
                titre: 'Aucune note pour cette série', densite: 'compact',
                texte: 'Écris ta première impression ci-dessous.',
            });
            return;
        }
        el.innerHTML =
            (here.length ? `<div class="notes-sec">Ce chapitre</div>${here.map(noteCard).join('')}` : '') +
            (rest.length ? `<div class="notes-sec">Ailleurs dans la série</div>${rest.map(noteCard).join('')}` : '');
        window.MHNotesImage.peindre(el);
        el.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => startEdit(notes.find(n => String(n.id) === b.dataset.edit))));
        el.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => removeNote(b.dataset.del)));
    }

    function noteCard(n) {
        const unit = window.MH?.unitLabel ? MH.unitLabel(n.source, { short: true }) : 'Chap.';
        const loc = [n.chapterNum != null ? `${unit} ${n.chapterNum}` : null,
            window.MH?.notePosLabel?.(n.source, n.page, { short: true }) || null]
            .filter(Boolean).join(' · ');
        const when = window.MH?.relTime ? MH.relTime(n.createdAt) : '';
        return `
        <article class="note-item" data-id="${n.id}">
            <div class="note-item-head">
                ${n.mood ? `<span class="note-mood" style="--h:${moodColor(n.mood)}">${moodLabel(n.mood)}</span>` : ''}
                <span class="note-loc">${esc(loc || 'Série')}</span>
                <span class="note-when">${esc(when)}</span>
                <span class="note-tools">
                    <button class="note-tool" data-edit="${n.id}" title="Modifier" aria-label="Modifier"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button>
                    <button class="note-tool" data-del="${n.id}" title="Supprimer" aria-label="Supprimer"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>
                </span>
            </div>
            ${window.MHNotesImage.figure(n, n.chapterId ? MH.readerHref(n.mangaId, n.chapterId, n.source, n.page) : 'notes.html')}
            ${n.body ? `<div class="note-body">${esc(n.body).replace(/\n/g, '<br>')}</div>` : ''}
        </article>`;
    }

    function startEdit(n) {
        if (!n) return;
        editingId = n.id;
        selectedMood = n.mood || null;
        image?.poser(n, ctx.capturer);
        const ta = root.querySelector('#notesText');
        ta.value = n.body; ta.focus();
        root.querySelector('#notesCharCount').textContent = `${n.body.length}/5000`;
        root.querySelector('#notesCancelEdit').hidden = false;
        root.querySelector('#notesSave').textContent = 'Enregistrer';   // UX-02 : « Mettre à jour » = extensions et application (docs/guides/lexique.md)
        paintMoods();
    }

    function resetComposer() {
        editingId = null; selectedMood = null;
        image?.poser(null, ctx.capturer);
        const ta = root.querySelector('#notesText');
        ta.value = '';
        root.querySelector('#notesCharCount').textContent = '';
        root.querySelector('#notesCancelEdit').hidden = true;
        root.querySelector('#notesSave').textContent = 'Enregistrer';
        paintMoods();
    }

    async function onSubmit(e) {
        e.preventDefault();
        const ta = root.querySelector('#notesText');
        const body = ta.value.trim();
        if (!body && !image?.present()) { ta.focus(); return; }
        const save = root.querySelector('#notesSave');
        save.disabled = true;
        try {
            if (editingId) {
                await API.me.updateNote(editingId, { body, mood: selectedMood, image: image?.valeur() });
                MH.toast?.('Note mise à jour');
            } else {
                const r = await API.me.addNote({
                    mangaId: ctx.mangaId, source: ctx.source, mangaTitle: ctx.mangaTitle, cover: ctx.cover,
                    chapterId: ctx.chapterId, chapterNum: ctx.chapterNum, page: ctx.page,
                    body, mood: selectedMood, image: image?.valeur(),
                });
                // DAT-20 : hors ligne, la note est gardée en file (api.js l'a
                // dit). Relire la liste au serveur échouerait et afficherait
                // une erreur par-dessus.
                if (r && r.enAttente) { resetComposer(); return; }
                MH.toast?.('Note enregistrée dans ton journal');
            }
            resetComposer();
            await loadList();
            updateBadge();
            // FEA-14 : le lecteur de romans redessine ses passages cités.
            window.dispatchEvent(new CustomEvent('notes:change'));
        } catch (err) { MH.toastErreur(err, { quoi: 'Note non enregistrée.' }); }
        finally { save.disabled = false; }
    }

    // UX-01 : annulable au lieu d'être confirmée.
    async function removeNote(id) {
        const avant = dernieresNotes.find(x => String(x.id) === String(id));
        try {
            const r = await API.me.removeNote(id);
            if (avant) avant.donneesImage = r?.image;
            await loadList(); updateBadge(); window.dispatchEvent(new CustomEvent('notes:change'));
            if (!avant || !MH.annuler) { MH.toast?.('Note supprimée'); return; }
            MH.annuler('Note supprimée', {
                surAnnulation: async () => { await MH.recreerNote(avant); await loadList(); updateBadge(); },
            });
        } catch (e) { MH.toastErreur(e, { quoi: 'Suppression impossible.' }); }
    }

    // Badge (compteur) sur le bouton Notes du lecteur, si présent.
    // Accepte un contexte explicite pour fonctionner sans avoir ouvert le panneau.
    async function updateBadge(context) {
        const btn = document.getElementById('btnNotes');
        const c = context || ctx;
        if (!btn || !c || !window.API?.isLoggedIn?.()) return;
        try {
            const notes = (await API.me.notes({ manga: c.mangaId })).notes || [];
            const n = c.chapterId ? notes.filter(x => x.chapterId === c.chapterId).length : notes.length;
            let dot = btn.querySelector('.notes-dot');
            if (n > 0) {
                if (!dot) { dot = document.createElement('span'); dot.className = 'notes-dot'; btn.appendChild(dot); }
                dot.textContent = n > 9 ? '9+' : n;
            } else if (dot) dot.remove();
        } catch (e) { window.MH?.err?.('notes-ui.js', e); }
    }

    function open(context) {
        if (!window.API?.isLoggedIn?.()) { window.MH?.toast?.('Connecte-toi pour prendre des notes'); return; }
        ctx = context || {};
        ensureRoot();
        root.querySelector('#notesCtx').textContent = ctxLabel();
        resetComposer();
        // Audit AMEL-44 : `context.prefill` permet d'ouvrir le composeur déjà
        // rempli — typiquement une citation sélectionnée dans le lecteur de
        // romans. Le curseur est placé APRÈS la citation : on vient écrire son
        // commentaire, pas réécrire le passage.
        if (ctx.prefill) {
            const ta = root.querySelector('#notesText');
            ta.value = ctx.prefill;
            root.querySelector('#notesCharCount').textContent = String(ta.value.length);
            setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 60);
        }
        document.getElementById('mh-bandeau')?.remove();   // il couvrait les boutons du bas
        root.classList.add('open');
        document.body.classList.add('notes-open');
        // Le panneau n'existe que dans le DOM : sans entree d'historique, le
        // bouton retour d'Android quitterait le chapitre en le laissant ouvert.
        fermerPanneau = window.MH?.surcouche ? MH.surcouche(fermerReel) : fermerReel;
        // DS-04 : le panneau couvre la page (voile, feuille au téléphone) :
        // le focus y entre, Tab y reste, Échap ferme et le focus revient.
        libererFocus = window.MH?.piegerFocus?.(root.querySelector('.notes-panel'), { surEchap: () => close() }) || (() => {});
        const voulu = ctx;
        preparerImage().then(async () => {
            if (ctx !== voulu) return;      // rouvert entre-temps pour une autre page
            await image.poser(null, voulu.capturer);
            if (voulu.capture) image.prendre(voulu.capturer);
        }).catch((e) => window.MH?.err?.('notes-ui.js', e));
        loadList();
    }
    let fermerPanneau = () => {};
    let libererFocus = () => {};
    function fermerReel() {
        if (!root) return;
        libererFocus();
        libererFocus = () => {};
        root.classList.remove('open');
        document.body.classList.remove('notes-open');
    }
    function close() { fermerPanneau(); fermerReel(); }

    // `MOODS`, `moodLabel` et `moodColor` sont EXPOSES : la page Journal en a
    // besoin pour filtrer, et les recopier la-bas ferait deux tables a tenir
    // a jour — la meme faute que le gabarit de notification dupliquee
    // (audit N2), reglee de la meme facon : une seule source.
    window.NotesUI = { open, close, updateBadge, MOODS, moodLabel, moodColor };
})();
