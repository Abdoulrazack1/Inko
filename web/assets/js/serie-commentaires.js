// serie-commentaires.js — les commentaires d'une fiche : lire, publier, répondre, signaler (ING-04).
//
// Chargé quand on s'en approche (serie.js, `approcherCommentaires`) : on lit la
// plupart des fiches sans descendre jusque-là.
(function () {
    'use strict';
    const MH = window.MH, API = window.API;
    /** Ce que la fiche prête : la série, ses chapitres et ce qui est lu. @type {any} */
    let page = null;

    function commentTimeAgo(d) {
        const t = new Date(d).getTime();
        if (isNaN(t)) return '';
        const s = Math.floor((Date.now() - t) / 1000);
        if (s < 60) return "à l'instant";
        const m = Math.floor(s / 60); if (m < 60) return `il y a ${m} min`;
        const h = Math.floor(m / 60); if (h < 24) return `il y a ${h} h`;
        const j = Math.floor(h / 24); if (j < 30) return `il y a ${j} j`;
        return MH.date(d);
    }
    // ── Portée, spoiler, ancrage (audit AMEL-50/51/52) ───────
    // La portée par défaut est `instance` : c'est ce que faisait le code
    // jusqu'ici pour un utilisateur connecté. Un défaut plus fermé aurait
    // change le sens des commentaires deja publiés ; un défaut plus ouvert
    // aurait publié sur le web des textes écrits pour des membres.
    const PREF_PORTEE = 'comment_portee';
    const PORTEES = ['private', 'instance', 'public'];
    const PORTEE_LABEL = { private: 'Moi seul', instance: 'Membres', public: 'Public' };
    function lirePortee() {
        const v = window.Storage?.getPref(PREF_PORTEE);
        return PORTEES.includes(v) ? v : 'instance';
    }
    function ecrirePortee(v) { if (PORTEES.includes(v)) window.Storage?.setPref(PREF_PORTEE, v); }
    function chapLabel(c) {
        const num = c.chapter != null && c.chapter !== '' ? `Ch. ${c.chapter}` : '';
        const t = (c.title || '').trim();
        return [num, t && t !== num ? t : ''].filter(Boolean).join(' — ') || c.id;
    }
    // Étiquette d'un commentaire ancré : on rattache l'id au chapitre chargé
    // pour afficher un numéro plutôt qu'un slug d'URL.
    function chapLabelParId(id) {
        const c = page.chapitreParId(id);
        return c ? chapLabel(c) : id;
    }

    // SOC-02 : les commentaires déjà affichés, revus une fois la liste des chapitres connue.
    function redessinerCommentaires() {
        const l = document.getElementById('commentsList');
        if (l && commentItems.length) renderCommentTree(l, commentItems);
    }
    // SOC-02 : jusqu'où la personne a lu — chapitres marqués lus et reprise.
    function chapitreEnAvance(c) {
        if (!c.chapterId || page.lus.has(c.chapterId) || page.progression?.chapterId === c.chapterId) return false;
        if (!page.chapitresRecus) return true;   // la liste arrive : replié en attendant, redessiné ensuite
        const ch = page.chapitreParId(c.chapterId);
        if (!ch) return false;   // chapitre inconnu ici : rien pour juger, on montre
        const n = parseFloat(ch.chapter);
        let lu = parseFloat(page.progression?.chapter);
        for (const x of page.chapitres || []) if (page.lus.has(x.id) && Number.isFinite(parseFloat(x.chapter))) lu = Math.max(Number.isFinite(lu) ? lu : -Infinity, parseFloat(x.chapter));
        return !(Number.isFinite(n) && Number.isFinite(lu) && n <= lu);
    }

    // Pagination par fil (audit N51) : on garde en mémoire les fils déjà chargés,
    // et « Voir les commentaires précédents » va chercher les fils plus anciens.
    const COMMENTS_PAGE = 50;
    let commentItems = [];      // commentaires chargés (racines + réponses)
    let commentHasMore = false;
    let commentTotal = 0;

    async function loadComments(opts = {}) {
        const more = !!opts.more;
        const listEl = document.getElementById('commentsList');
        const formEl = document.getElementById('commentForm');
        const countEl = document.getElementById('commentCount');
        if (!listEl) return;
        if (!more && formEl) {
            if (API.isLoggedIn()) {
                // Audit AMEL-50/51/52 : la portée, le marqueur de spoiler et
                // l'ancrage se décident À LA PUBLICATION. Reléguer ces choix
                // dans un réglage global reviendrait à ne jamais les faire —
                // ils dépendent du commentaire, pas de l'utilisateur.
                const portee = lirePortee();
                const chapsAncrables = (page.chapitres || []).slice(0, 200);
                formEl.innerHTML = `
                    <div class="comment-compose">
                        <textarea id="commentInput" class="comment-textarea" rows="2" maxlength="1000" aria-label="Ton commentaire sur cette serie" placeholder="Partage ton avis sur ${MH.esc(page.manga.title || 'cette série')}…"></textarea>
                        <div class="comment-compose-opts">
                            <label class="comment-opt" title="Qui pourra lire ce commentaire">
                                <span>Visible par</span>
                                <select id="commentVis" class="champ">
                                    <option value="private"  ${portee === 'private'  ? 'selected' : ''}>Moi seul</option>
                                    <option value="instance" ${portee === 'instance' ? 'selected' : ''}>Les membres</option>
                                    <option value="public"   ${portee === 'public'   ? 'selected' : ''}>Tout le monde</option>
                                </select>
                            </label>
                            ${chapsAncrables.length ? `
                            <label class="comment-opt" title="Rattacher ce commentaire à un chapitre">
                                <span>Chapitre</span>
                                <select id="commentChap">
                                    <option value="">Toute la série</option>
                                    ${chapsAncrables.map(c => `<option value="${MH.esc(c.id)}">${MH.esc(chapLabel(c))}</option>`).join('')}
                                </select>
                            </label>` : ''}
                            <label class="comment-opt comment-opt-check" title="Masquer le texte derrière un avertissement">
                                <input type="checkbox" id="commentSpoiler"> <span>Spoiler</span>
                            </label>
                        </div>
                        <div class="comment-compose-foot">
                            <span class="comment-len" id="commentLen">0 / 1000</span>
                            <button class="btn btn-primary btn-sm" id="commentSend">Publier</button>
                        </div>
                    </div>`;
                const ta = formEl.querySelector('#commentInput');
                const len = formEl.querySelector('#commentLen');
                ta.addEventListener('input', () => { len.textContent = `${ta.value.length} / 1000`; });
                // La portée est le seul des trois choix qui relève d'une
                // habitude : on la retient, pas le spoiler ni le chapitre.
                formEl.querySelector('#commentVis')?.addEventListener('change', e => ecrirePortee(e.target.value));
                // Pré-sélectionne le chapitre en cours de lecture : c'est
                // presque toujours celui dont on veut parler.
                const selChap = formEl.querySelector('#commentChap');
                const enCours = page.progression?.chapterId;
                if (selChap && enCours && [...selChap.options].some(o => o.value === enCours)) selChap.value = enCours;
                const send = async () => {
                    const text = ta.value.trim();
                    if (!text) return;
                    const btn = formEl.querySelector('#commentSend');
                    btn.disabled = true;
                    try {
                        await API.comments.add(page.manga.id, {
                            text,
                            visibility: formEl.querySelector('#commentVis')?.value || 'instance',
                            chapterId: selChap?.value || null,
                            spoiler: !!formEl.querySelector('#commentSpoiler')?.checked,
                        });
                        ta.value = ''; len.textContent = '0 / 1000';
                        const sp = formEl.querySelector('#commentSpoiler'); if (sp) sp.checked = false;
                        await loadComments();
                        MH.toast?.('Commentaire publié');
                    } catch (e) { MH.toastErreur(e, { quoi: 'Commentaire non publié.' }); }
                    finally { btn.disabled = false; }
                };
                formEl.querySelector('#commentSend').addEventListener('click', send);
                ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
            } else {
                formEl.innerHTML = `<div class="comment-login-hint">Connecte-toi pour laisser un commentaire.</div>`;
            }
        }
        const rootsLoaded = commentItems.filter(c => !c.parentId).length;
        let res;
        try {
            res = more
                ? await API.comments.list(page.manga.id, { limit: COMMENTS_PAGE, offset: rootsLoaded })
                // rafraîchissement : on recharge autant de fils qu'affichés pour ne pas rétrécir la vue
                : await API.comments.list(page.manga.id, { limit: Math.max(COMMENTS_PAGE, rootsLoaded) });
        } catch (e) { res = { items: [], total: 0, hasMore: false }; }
        // Tolère l'ancien format tableau (réponse encore en cache Service Worker)
        const items = Array.isArray(res) ? res : (res.items || []);
        commentHasMore = Array.isArray(res) ? false : !!res.hasMore;
        commentTotal   = Array.isArray(res) ? items.length : (res.total || 0);
        if (more) {
            const seen = new Set(commentItems.map(c => c.id));
            commentItems = commentItems.concat(items.filter(c => !seen.has(c.id)));
        } else {
            commentItems = items;
        }
        if (countEl) countEl.textContent = commentTotal ? `· ${commentTotal}` : '';
        if (!commentItems.length) {
            MH.poserEtatVide(listEl, {
                titre: 'Aucun commentaire', densite: 'compact',
                texte: 'Sois le premier à donner ton avis.',
            });
            return;
        }
        renderCommentTree(listEl, commentItems);
    }

    // Transforme @username en lien vers le profil public (sur texte déjà échappé)
    function linkifyMentions(escapedText) {
        return escapedText.replace(/@([A-Za-z0-9_]{2,50})/g,
            '<a href="u.html?u=$1" class="comment-user">@$1</a>');
    }

    function renderCommentTree(listEl, comments) {
        const me      = API.user || {};
        const myName  = me.username;
        const isAdmin = me.role === 'admin';
        const loggedIn = API.isLoggedIn();

        // Regroupe chaque commentaire sous son ancêtre racine (2 niveaux visuels)
        const byId = new Map(comments.map(c => [c.id, c]));
        const rootOf = (c) => { let cur = c, guard = 0; while (cur.parentId && byId.get(cur.parentId) && guard++ < 50) cur = byId.get(cur.parentId); return cur; };
        const roots = comments.filter(c => !c.parentId);
        const repliesByRoot = new Map();
        comments.filter(c => c.parentId).forEach(c => {
            const r = rootOf(c).id;
            (repliesByRoot.get(r) || repliesByRoot.set(r, []).get(r)).push(c);
        });
        roots.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)); // récents en haut

        // SOC-02 : un commentaire rattaché à un chapitre que l'on n'a pas encore
        // atteint reste replié, même sans marque de spoiler — ses réponses aussi.
        const voiles = new Set(roots.filter(r => r.user !== myName && chapitreEnAvance(r)).map(r => r.id));

        const one = (c, isReply, enAvance = false) => {
            const canDel = loggedIn && (c.user === myName || isAdmin);
            const flagged = isAdmin && c.reports > 0 ? `<span class="comment-signale">${c.reports} signalement(s)</span>` : '';
            // Audit AMEL-50 : la portée n'est affichée que quand elle s'écarte
            // du défaut — signaler « membres » sur chaque commentaire serait du
            // bruit, signaler « privé » ou « public » est une information.
            const badgePortee = c.visibility && c.visibility !== 'instance'
                ? `<span class="comment-vis comment-vis-${c.visibility}">${PORTEE_LABEL[c.visibility] || c.visibility}</span>` : '';
            // Audit AMEL-52 : sans étiquette, un commentaire sur le chapitre 3
            // et un sur le 300 se ressemblent — et le second gâche le premier.
            const badgeChap = c.chapterId
                ? `<a class="comment-chap" href="${MH.esc(MH.readerHref(page.manga.id, c.chapterId, API.sources.current))}">${MH.esc(chapLabelParId(c.chapterId))}</a>` : '';
            // Audit AMEL-51 : masqué par défaut, révélé au clic. Le texte reste
            // dans le DOM (il est déjà arrivé du serveur) mais n'est pas
            // lisible : c'est un avertissement, pas un contrôle d'accès.
            const corps = linkifyMentions(MH.esc(c.text || ''));
            const voile = enAvance
                ? (isReply ? 'Réponse à un commentaire sur un chapitre que tu n’as pas encore lu — afficher' : `Sur ${chapLabelParId(c.chapterId)}, que tu n’as pas encore lu — afficher`)
                : c.spoiler ? 'Spoiler — cliquer pour afficher' : '';
            const texte = voile
                ? `<div class="comment-text comment-spoiler${enAvance ? ' comment-avance' : ''}" data-spoiler="${c.id}" role="button" tabindex="0"
                        aria-label="${MH.esc(enAvance ? 'Commentaire masqué : chapitre pas encore lu — afficher' : 'Spoiler masqué — afficher')}"><span class="comment-spoiler-veil">${MH.esc(voile)}</span><span class="comment-spoiler-body">${corps}</span></div>`
                : `<div class="comment-text">${corps}</div>`;
            return `
            <div class="comment-item${isReply ? ' comment-reponse' : ''}" id="comment-${c.id}" data-cid="${c.id}">
                <div class="comment-avatar">${MH.esc((c.user || '?').slice(0, 1).toUpperCase())}</div>
                <div class="comment-body">
                    <div class="comment-head">
                        <a class="comment-user" href="u.html?u=${encodeURIComponent(c.user || '')}">${MH.esc(c.user || 'Anonyme')}</a>
                        <span class="comment-date">${commentTimeAgo(c.createdAt)}</span>
                        ${badgeChap}${badgePortee}${flagged}
                    </div>
                    ${texte}
                    <div class="comment-actions">
                        ${loggedIn ? `<button type="button" data-reply="${c.id}" data-replyuser="${MH.esc(c.user || '')}" class="comment-act">Répondre</button>` : ''}
                        ${loggedIn && c.user !== myName ? `<button type="button" data-report="${c.id}" class="comment-act">Signaler</button>` : ''}
                        ${canDel ? `<button type="button" data-del="${c.id}" class="comment-act comment-act--danger">Supprimer</button>` : ''}
                    </div>
                    <div class="comment-replybox" data-replybox="${c.id}"></div>
                </div>
            </div>`;
        };

        listEl.innerHTML = roots.map(r => {
            const replies = (repliesByRoot.get(r.id) || []).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
            const enAvance = voiles.has(r.id);
            return one(r, false, enAvance) + replies.map(rep => one(rep, true, enAvance)).join('');
        }).join('');

        if (commentHasMore) {
            const moreBtn = document.createElement('button');
            moreBtn.type = 'button';
            moreBtn.className = 'btn btn-secondary btn-sm comment-plus';
            moreBtn.textContent = 'Voir les commentaires précédents';
            moreBtn.onclick = () => { moreBtn.disabled = true; loadComments({ more: true }); };
            listEl.appendChild(moreBtn);
        }

        // Interactions (handler unique, ré-assigné à chaque rendu)
        listEl.onclick = async (e) => {
            const spoil     = e.target.closest('[data-spoiler]');
            const replyBtn  = e.target.closest('[data-reply]');
            const reportBtn = e.target.closest('[data-report]');
            const delBtn    = e.target.closest('[data-del]');
            // Le dévoilement passe avant : un lien @mention à l'intérieur d'un
            // spoiler ne doit pas être cliquable tant qu'il est masqué.
            if (spoil && !spoil.classList.contains('revealed')) {
                e.preventDefault(); spoil.classList.add('revealed');
                spoil.setAttribute('aria-label', 'Spoiler affiché'); return;
            }
            if (replyBtn)  return openReplyBox(replyBtn.dataset.reply, replyBtn.dataset.replyuser);
            if (reportBtn) return reportComment(reportBtn.dataset.report);
            if (delBtn)    return deleteComment(delBtn.dataset.del);
        };
        // Accessible au clavier : le voile est un `role=button`, il doit
        // répondre à Entrée et Espace comme n'importe quel bouton.
        listEl.onkeydown = (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            const spoil = e.target.closest('[data-spoiler]');
            if (!spoil || spoil.classList.contains('revealed')) return;
            e.preventDefault(); spoil.classList.add('revealed');
            spoil.setAttribute('aria-label', 'Spoiler affiché');
        };
    }

    function openReplyBox(parentId, replyUser) {
        const box = document.querySelector(`[data-replybox="${parentId}"]`);
        if (!box) return;
        if (box.dataset.open) { box.innerHTML = ''; box.dataset.open = ''; return; }
        box.dataset.open = '1';
        box.innerHTML = `
            <div class="comment-reponse-boite">
                <textarea class="comment-textarea" rows="2" maxlength="1000" aria-label="Ta réponse" placeholder="Répondre à @${MH.esc(replyUser)}…"></textarea>
                <div>
                    <label class="comment-opt comment-opt-check">
                        <input type="checkbox" data-replyspoiler="${parentId}"> <span>Spoiler</span>
                    </label>
                    <button class="btn btn-ghost btn-sm" data-replycancel="${parentId}">Annuler</button>
                    <button class="btn btn-primary btn-sm" data-replysend="${parentId}">Répondre</button>
                </div>
            </div>`;
        // Audit S3 : le préfixe « @pseudo » est posé via .value (DOM), jamais
        // interpolé dans le HTML — un pseudo contenant </textarea> cassait le
        // parsing RCDATA et injectait un élément réel (XSS stocké).
        const ta = box.querySelector('textarea');
        ta.value = `@${replyUser} `;
        ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
        box.querySelector('[data-replycancel]').onclick = () => { box.innerHTML = ''; box.dataset.open = ''; };
        box.querySelector('[data-replysend]').onclick = async (ev) => {
            const text = ta.value.trim(); if (!text) return;
            ev.target.disabled = true;
            // La portée n'est pas proposée ici : le serveur ramène de toute
            // façon la réponse à celle du parent (on ne peut pas rendre plus
            // visible un fil en y répondant). Proposer un choix sans effet
            // serait pire que de ne rien proposer.
            const spoiler = !!box.querySelector('[data-replyspoiler]')?.checked;
            try { await API.comments.reply(page.manga.id, +parentId, text, { spoiler }); await loadComments(); MH.toast?.('Réponse publiée'); }
            catch (e2) { MH.toastErreur(e2, { quoi: 'Réponse non publiée.' }); ev.target.disabled = false; }
        };
    }

    async function reportComment(id) {
        const reason = await MH.prompt('Signaler ce commentaire', { message: 'Raison (optionnel)', placeholder: 'Spam, spoiler…', okText: 'Signaler' });
        if (reason === null) return; // annulé
        try { await API.comments.report(+id, reason || ''); MH.toast?.('Commentaire signalé. Merci.'); }
        catch (e) { MH.toastErreur(e, { quoi: 'Signalement non envoyé.' }); }
    }

    async function deleteComment(id) {
        if (!await MH.confirm('Supprimer ce commentaire ?', { danger: true, okText: 'Supprimer' })) return;
        try { await API.comments.remove(+id); await loadComments(); MH.toast?.('Commentaire supprimé'); }
        catch (e) { MH.toastErreur(e, { quoi: 'Suppression impossible.' }); }
    }

    window.MHCommentaires = {
        /** @param {any} contexte */
        monter(contexte) { page = contexte; return loadComments(); },
        redessiner: redessinerCommentaires,
    };
})();
