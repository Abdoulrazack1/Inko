// dossiers-surveilles.js — la carte « Dossiers surveillés » (FMT-02)
// ------------------------------------------------------------
// L'administrateur, sur l'ordinateur qui héberge Inko, pointe un dossier de
// BD, mangas ou livres. Le hub l'indexe sans rien copier et le relit tout
// seul ; les fichiers apparaissent dans Bibliothèque › Mes fichiers.
(function () {
    'use strict';
    const quand = (d) => (d ? MH.date(d) + ' à ' + new Date(d).toLocaleTimeString(MH.locale?.() || 'fr-FR', { hour: '2-digit', minute: '2-digit' }) : 'jamais');
    const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
    const messageDe = (e) => (e.network ? 'Le hub ne répond pas. Réessaie dans un instant.' : (e.data && e.data.error) || e.message);

    function ligne(d) {
        const etat = d.erreur ? d.erreur
            : `${pluriel(d.fichiers, 'fichier')}${d.nonLus ? ` · ${d.nonLus} CBR, CB7 ou CBT non suivis` : ''} · relu ${quand(d.dernierPassage)}`;
        return MH.html`<div class="set-row dossier-surveille" data-dossier="${d.id}">
            <div><code class="emplacement-ou">${d.chemin}</code><div class="set-row-desc${d.erreur ? ' dossier-erreur' : ''}">${etat}</div></div>
            <div class="emplacement-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-analyser aria-label="Relire maintenant : ${d.chemin}">Relire</button>
                <button type="button" class="btn btn-ghost btn-sm" data-retirer aria-label="Ne plus suivre : ${d.chemin}">Retirer</button>
            </div></div>`;
    }

    function bilanTexte(b) {
        if (!b) return 'Dossier relu';
        if (b.erreur) return 'Dossier introuvable sur le hub';
        const l = [b.ajoutes && pluriel(b.ajoutes, 'ajout'), b.modifies && pluriel(b.modifies, 'mise') + ' à jour', b.retires && pluriel(b.retires, 'retrait')].filter(Boolean);
        return l.length ? l.join(', ') : 'Rien de nouveau';
    }

    async function monter() {
        const carte = document.getElementById('dossiersCard');
        if (!carte || API.user?.role !== 'admin') return;
        const liste = document.getElementById('dossiersListe');
        const form = /** @type {HTMLFormElement} */ (document.getElementById('dossiersAjout'));
        const champ = /** @type {HTMLInputElement} */ (document.getElementById('dossiersChemin'));
        const erreur = document.getElementById('dossiersErreur');
        const peindre = (r) => {
            liste.innerHTML = r.dossiers.length ? r.dossiers.map(ligne).join('')
                : MH.html`<p class="set-row-desc">Aucun dossier suivi pour l’instant.</p>`;
        };
        const charger = async () => peindre(await API.dossiers.liste());
        // Téléphone appairé : le hub refuse, la carte reste masquée.
        try { await charger(); } catch (e) { return; }
        carte.hidden = false;

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const chemin = champ.value.trim();
            if (!chemin) { champ.focus(); return; }
            const bouton = form.querySelector('button[type="submit"]');
            bouton.disabled = true; erreur.hidden = true;
            bouton.textContent = 'Lecture du dossier…';
            try {
                const r = await API.dossiers.ajouter(chemin);
                champ.value = '';
                MH.toast(`Dossier suivi : ${pluriel(r.dossier.fichiers, 'fichier')}`);
                await charger();
            } catch (err) { erreur.textContent = messageDe(err); erreur.hidden = false; }
            finally { bouton.disabled = false; bouton.textContent = 'Suivre ce dossier'; }
        });

        liste.addEventListener('click', async (e) => {
            const b = e.target.closest('button');
            const l = b && b.closest('[data-dossier]');
            if (!l) return;
            const id = l.dataset.dossier, chemin = l.querySelector('code').textContent;
            if (b.hasAttribute('data-retirer')) {
                if (!await MH.confirm(`Ses fichiers quittent « Mes fichiers ». Rien n’est effacé sur le disque.`, { title: `Ne plus suivre ${chemin} ?`, okText: 'Retirer' })) return;
            }
            b.disabled = true;
            try {
                if (b.hasAttribute('data-retirer')) { await API.dossiers.retirer(id); MH.toast('Dossier retiré'); }
                else MH.toast(bilanTexte((await API.dossiers.analyser(id)).bilan));
                await charger();
            } catch (err) { b.disabled = false; MH.toastErreur ? MH.toastErreur(err) : MH.toast(messageDe(err)); }
        });
    }

    window.MH = window.MH || {};
    window.MH.dossiersSurveilles = { monter, ligne, bilanTexte };
})();
