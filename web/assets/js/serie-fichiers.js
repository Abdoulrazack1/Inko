// serie-fichiers.js — les fichiers qu'une bibliothèque donne à télécharger (EPUB, PDF…)
//
// La source dit quels fichiers elle a et pourquoi ils peuvent être distribués.
// « Ajouter » passe la main à la page « Mes fichiers », qui importe déjà tout
// le reste : même file, mêmes contrôles, même quota.
(function () {
    'use strict';
    const MH = window.MH, API = window.API;
    const CLE = 'inko_livre_a_importer';
    const NOMS = { epub: 'EPUB', pdf: 'PDF', cbz: 'CBZ', mobi: 'Kindle (MOBI)', azw3: 'Kindle (AZW3)', fb2: 'FB2', m4b: 'Livre audio (M4B)', mp3: 'Livre audio (MP3)' };
    const DROITS = new Map([
        ['domaine-public', (s) => `Dans le domaine public d’après ${s}. La durée des droits change d’un pays à l’autre.`],
        ['libre', (s) => `Diffusion autorisée, d’après ${s}.`],
        ['catalogue', (s) => `Proposé par ton catalogue ${s}.`],
    ]);
    const nomDe = (manga, f) => [manga.author, manga.title].map((t) => String(t || '').replace(/[\x00-\x1f<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100)).filter(Boolean).join(' - ') + '.' + f.format;

    function enregistrer(fichier) {
        const url = URL.createObjectURL(fichier), a = document.createElement('a');
        a.href = url; a.download = fichier.name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    }

    async function monter({ bloc, manga, source }) {
        if (!bloc || (!API.isLoggedIn() && !window.INKO_AUTONOME)) return;
        const s = ((await API.sources.list()) || []).find((x) => x.id === source);
        if (!s || !(s.capabilities || []).includes('files')) return;
        const files = ((await API.mangas.files(source, manga.id)) || {}).files || [];
        if (!files.length || !bloc.isConnected) return;
        const droits = DROITS.get(files[0].droits);
        bloc.innerHTML = MH.html`<div class="chapters-block-header"><h2 class="chapters-block-title">Télécharger le livre</h2></div>
            <ul class="fichiers-livre">${files.map((f, i) => {
                const nom = NOMS[f.format] || f.format;
                return MH.html`<li><div><strong>${nom}</strong>${f.label || f.size ? MH.html`<span>${[f.label, f.size ? MH.octets(f.size) : ''].filter(Boolean).join(' · ')}</span>` : ''}</div>
                    <button type="button" class="btn btn-primary btn-sm" data-ajouter="${i}" aria-label="${`Ajouter à mes fichiers, ${nom}`}">Ajouter à mes fichiers</button>
                    <button type="button" class="btn btn-ghost btn-sm" data-garder="${i}" aria-label="${`Enregistrer, ${nom}`}">Enregistrer</button></li>`;
            })}</ul>
            <p class="edition-note">${typeof droits === 'function' ? droits(s.name) : ''}</p>`.toString();
        bloc.hidden = false;
        bloc.addEventListener('click', async (e) => {
            const b = /** @type {HTMLButtonElement} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
            if (!b) return;
            const f = files[+(b.dataset.ajouter ?? b.dataset.garder)], nom = nomDe(manga, f);
            if (b.dataset.ajouter) {
                sessionStorage.setItem(CLE, JSON.stringify({ source, id: manga.id, fichier: f, nom }));
                location.href = 'import.html';
                return;
            }
            const texte = b.textContent;
            b.disabled = true; b.textContent = 'Téléchargement…';
            try { enregistrer(await API.mangas.fichier(source, manga.id, f, nom, (p) => { b.textContent = `${Math.round(p * 100)} %`; })); }
            catch (err) { MH.toastErreur(err); }
            b.disabled = false; b.textContent = texte;
        });
    }

    window.MHFichiersLivre = { monter, nomDe };
})();
