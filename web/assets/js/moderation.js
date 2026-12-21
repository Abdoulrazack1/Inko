// ============================================================
// moderation.js — les comptes et les signalements d'une instance (FON-05)
// ------------------------------------------------------------
// « Signaler » existait sous chaque commentaire ; personne ne pouvait lire les
// signalements. Carte des Paramètres, pour l'administrateur d'une instance à
// plusieurs comptes. En mode local (un seul compte), elle n'apparaît pas.
// ============================================================
(function () {
    'use strict';

    const compte = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;

    function htmlSignalements(liste) {
        const { esc } = window.MH;
        if (!liste.length) return '<p class="set-row-desc">Aucun signalement en attente.</p>';
        return liste.map((r) => {
            // PAGE-18 : une liste signalée se rend privée, elle ne se supprime pas.
            const estListe = !!r.listId;
            const titre = estListe
                ? `Liste « <a href="liste.html?id=${encodeURIComponent(r.listId)}">${esc(r.listName || 'supprimée')}</a> »${r.listPublic === false ? ' (déjà privée)' : ''}`
                : esc(r.commentText || 'Commentaire déjà supprimé');
            const plusieurs = r.reportCount > 1 ? ` · ${r.reportCount} signalements` : '';
            return `<div class="set-row" data-signalement="${esc(String(r.id))}">
            <div>
                <div class="set-row-label">${titre}</div>
                <div class="set-row-desc">${estListe ? 'De' : 'Écrit par'} ${esc(r.author || 'un compte supprimé')}, signalé par ${esc(r.reporter || 'un compte supprimé')}${r.reason ? ` : « ${esc(r.reason)} »` : ''}${plusieurs}</div>
            </div>
            <div class="mod-actions">
                <button type="button" class="btn btn-ghost btn-sm" data-action="dismiss">Ignorer</button>
                ${estListe && r.listPublic ? '<button type="button" class="btn btn-secondary btn-sm" data-action="delete">Rendre privée</button>'
                    : r.commentId ? '<button type="button" class="btn btn-secondary btn-sm" data-action="delete">Supprimer</button>' : ''}
            </div>
        </div>`;
        }).join('');
    }

    function htmlRecents(liste) {
        const { esc } = window.MH;
        if (!liste.length) return '<p class="set-row-desc">Aucun commentaire.</p>';
        return liste.map((c) => `<div class="set-row" data-commentaire="${esc(String(c.id))}">
            <div>
                <div class="set-row-label">${esc(c.text)}</div>
                <div class="set-row-desc">${esc(c.user)} sur <a href="serie.html?id=${encodeURIComponent(c.mangaId)}${c.mangaSource ? '&source=' + encodeURIComponent(c.mangaSource) : ''}">${esc(c.mangaTitle || 'cette série')}</a></div>
            </div>
            <div class="mod-actions"><button type="button" class="btn btn-secondary btn-sm" data-action="delete">Supprimer</button></div>
        </div>`).join('');
    }

    function htmlComptes(liste, moi) {
        const { esc } = window.MH;
        if (!liste.length) return '<p class="set-row-desc">Aucun compte trouvé.</p>';
        return liste.map((u) => `<div class="set-row" data-compte="${esc(String(u.id))}" data-nom="${esc(u.username)}">
            <div>
                <div class="set-row-label">${esc(u.username)}${u.role === 'admin' ? ' · administrateur' : ''}${u.enfant ? ' · profil enfant' : ''}${u.banned ? ' · suspendu' : ''}</div>
                <div class="set-row-desc">${esc(u.email || '')} · ${compte(u.chaptersRead || 0, 'chapitre')} · ${compte(u.comments || 0, 'commentaire')}</div>
            </div>
            ${u.id === moi ? '' : `<div class="mod-actions">
                ${u.role === 'admin' ? '' : `<button type="button" class="btn btn-ghost btn-sm" data-parental>${u.enfant ? 'Profil enfant…' : 'Faire un profil enfant…'}</button>`}
                ${u.role === 'admin' ? '' : '<button type="button" class="btn btn-ghost btn-sm" data-quotas>Limites…</button>'}
                <button type="button" class="btn btn-ghost btn-sm" data-role="${u.role === 'admin' ? 'user' : 'admin'}">${u.role === 'admin' ? 'Retirer l’administration' : 'Nommer administrateur'}</button>
                <button type="button" class="btn btn-secondary btn-sm" data-suspendre="${u.banned ? '0' : '1'}">${u.banned ? 'Rétablir' : 'Suspendre'}</button>
            </div>`}
        </div>`).join('');
    }

    async function monter() {
        const { API, MH } = window;
        const carte = document.getElementById('moderationCard');
        if (!carte || API.user?.role !== 'admin') return;
        const p = await API.auth.providers().catch(() => null);
        if (!p || !p.motDePasse) return;   // mode local : un seul compte
        const zs = document.getElementById('modSignalements');
        const zr = document.getElementById('modRecents');
        const zc = document.getElementById('modComptes');
        const champ = /** @type {HTMLInputElement} */ (document.getElementById('modRecherche'));
        const rate = (e) => MH.toastErreur ? MH.toastErreur(e) : MH.toast?.(e.message);

        const signalements = async () => { zs.innerHTML = htmlSignalements(await API.admin.reports()); };
        const recents = async () => { zr.innerHTML = htmlRecents(await API.comments.recent(6)); };
        const commentaires = () => Promise.all([signalements(), recents()]);
        let tour = 0;
        const comptes = async () => {
            const n = ++tour;
            const liste = await API.admin.users(champ.value.trim());
            if (n === tour) zc.innerHTML = htmlComptes(liste, API.user.id);   // une réponse tardive n'écrase pas la dernière
        };
        try { await Promise.all([commentaires(), comptes()]); }
        catch (e) { return; }
        carte.hidden = false;
        MH.invitations?.monter(document.getElementById('modInscriptions'));   // CPT-05

        let attente;
        champ.addEventListener('input', () => { clearTimeout(attente); attente = setTimeout(() => comptes().catch(rate), 250); });

        carte.addEventListener('click', async (e) => {
            const b = e.target.closest('button');
            if (!b) return;
            const sig = b.closest('[data-signalement]'), cpt = b.closest('[data-compte]');
            const com = b.closest('[data-commentaire]');
            const nom = cpt?.dataset.nom;
            let question = '', faire, suite;
            if (cpt && b.hasAttribute('data-quotas')) {
                MH.quotasComptes?.regler({ id: +cpt.dataset.compte, nom });
                return;
            }
            if (cpt && b.hasAttribute('data-parental')) {
                MH.parental?.regler({ id: +cpt.dataset.compte, nom, apres: () => comptes().catch(rate) });
                return;
            }
            if (com) {
                question = 'Supprimer ce commentaire et ses réponses ? C’est définitif.';
                faire = () => API.comments.remove(+com.dataset.commentaire);
                suite = commentaires;
            } else if (sig) {
                if (b.dataset.action === 'delete') {
                    question = sig.querySelector('a[href^="liste.html"]')
                        ? 'Rendre cette liste privée ? Elle reste à son auteur, mais plus personne d’autre ne la voit.'
                        : 'Supprimer ce commentaire et ses réponses ? C’est définitif.';
                }
                faire = () => API.admin.resolveReport(sig.dataset.signalement, b.dataset.action);
                suite = commentaires;
            } else if (b.dataset.role) {
                question = b.dataset.role === 'admin'
                    ? `Donner à ${nom} tous les droits sur cette instance ?` : `Retirer l’administration à ${nom} ?`;
                faire = () => API.admin.setRole(cpt.dataset.compte, b.dataset.role);
                suite = comptes;
            } else if (b.dataset.suspendre) {
                const suspendre = b.dataset.suspendre === '1';
                if (suspendre) question = `Suspendre ${nom} ? Ce compte ne pourra plus se connecter. Ses données restent.`;
                faire = () => API.admin.setBan(cpt.dataset.compte, suspendre);
                suite = comptes;
            } else return;
            if (question && !await MH.confirm(question, { danger: true, okText: b.textContent.trim() })) return;
            b.disabled = true;
            try { await faire(); await suite(); }
            catch (err) { b.disabled = false; rate(err); }
        });
    }

    window.MH = window.MH || {};
    window.MH.moderation = { monter, htmlSignalements, htmlRecents, htmlComptes };
})();
