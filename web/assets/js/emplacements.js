// emplacements.js — la carte « Où sont mes données » (HUB-07)
(function () {
    'use strict';
    const NOMS = {
        base: ['Bibliothèque et progression', 'Arrête Inko avant de copier ce dossier.'],
        sauvegardes: ['Sauvegardes automatiques', 'Elles ne contiennent pas les fichiers importés.'],
        imports: ['Fichiers importés', 'EPUB, CBZ et PDF. Copie ce dossier à part pour les garder.'],
        journal: ['Journal du serveur', 'Utile pour comprendre une panne.'],
    };

    function ligne(d, ouvrable) {
        const [nom, aide] = NOMS[d.cle] || [d.cle, ''];
        const ou = d.chemin || `MySQL · ${d.serveur} · ${d.nom}`;
        const note = !d.chemin ? 'Cette base est gérée par ton serveur MySQL.' : d.existe ? aide : 'Pas encore créé.';
        return MH.html`<div class="set-row emplacement">
            <div><div class="set-row-label">${nom}</div><code class="emplacement-ou">${ou}</code><div class="set-row-desc">${note}</div></div>
            <div class="emplacement-actions">
                ${MH.brut(d.chemin ? MH.html`<button type="button" class="btn btn-secondary btn-sm" data-copier="${d.chemin}" aria-label="Copier le chemin : ${nom}">Copier</button>` : '')}
                ${MH.brut(ouvrable && d.existe ? MH.html`<button type="button" class="btn btn-secondary btn-sm" data-ouvrir="${d.cle}" aria-label="Ouvrir le dossier : ${nom}">Ouvrir</button>` : '')}
            </div></div>`;
    }

    async function monter() {
        const carte = document.getElementById('emplacementsCard'), liste = document.getElementById('emplacementsListe');
        if (!carte || !liste || API.user?.role !== 'admin') return;
        let r;
        // Téléphone appairé : le serveur refuse, la carte reste masquée.
        try { r = await API.me.emplacements(); } catch (e) { return; }
        if (!Array.isArray(r?.dossiers)) return;
        liste.innerHTML = r.dossiers.map((d) => ligne(d, r.ouvrable)).join('');
        carte.style.display = '';
        liste.onclick = async (ev) => {
            const b = ev.target.closest('button');
            if (!b) return;
            if (b.dataset.copier) {
                try { await navigator.clipboard.writeText(b.dataset.copier); MH.toast('Chemin copié'); }
                catch (e) {
                    // Presse-papiers refusé : on sélectionne, Ctrl+C suffit.
                    getSelection().selectAllChildren(b.closest('.emplacement').querySelector('code'));
                    MH.toast('Chemin sélectionné : Ctrl+C pour le copier');
                }
            } else if (b.dataset.ouvrir) {
                try { await API.me.emplacementOuvrir(b.dataset.ouvrir); } catch (e) { MH.toastErreur(e); }
            }
        };
    }

    window.MH = window.MH || {};
    window.MH.emplacements = { monter, ligne };
})();
