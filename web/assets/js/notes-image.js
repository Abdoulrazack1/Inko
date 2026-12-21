// notes-image.js — STA-08 : une image dans une note (photo, dessin, capture de la page lue)
//
// Chargé à la demande par le composeur des lecteurs et par le journal. L'image
// est réduite ICI avant l'envoi : le serveur la range dans la base, avec la
// note, donc elle suit l'export et les sauvegardes. La liste des notes dit
// seulement qu'une image existe ; elle est lue quand sa note devient visible.
(function () {
    'use strict';
    const MH = window.MH, API = window.API;
    // Sans PC, les notes vivent dans le petit stockage de l'application.
    const POIDS = () => (window.INKO_NATIF?.dansApp ? 90000 : 200000);

    async function reduire(blob) {
        await MH.charger('assets/js/serie-perso.js');
        return window.MHPerso.reduire(blob, { largeur: 1000, poids: POIDS() });
    }

    /**
     * Les boutons et l'aperçu, à poser dans un formulaire de note.
     * `valeur()` : une image neuve, `null` si elle a été retirée, `undefined` si rien n'a changé.
     */
    function champ() {
        let capturer = null, neuve, avant = false, lot = 0;
        const el = document.createElement('div');
        el.className = 'note-joindre';
        el.innerHTML = MH.html`<div class="note-apercu" hidden><img alt="Image jointe à la note">
                <button type="button" class="btn btn-ghost btn-sm" data-img="retirer">Retirer l’image</button></div>
            <button type="button" class="btn btn-ghost btn-sm" data-img="choisir">Ajouter une image</button>
            <button type="button" class="btn btn-ghost btn-sm" data-img="capturer" hidden>Capturer la page</button>
            <input type="file" accept="image/*" hidden aria-label="Image à joindre">`;
        const fichier = el.querySelector('input'), apercu = el.querySelector('.note-apercu');
        const bouton = (n) => el.querySelector(`[data-img="${n}"]`);

        function peindre(src) {
            apercu.hidden = !src;
            if (src) apercu.querySelector('img').src = src; else apercu.querySelector('img').removeAttribute('src');
            bouton('choisir').textContent = src ? 'Changer l’image' : 'Ajouter une image';
            bouton('capturer').hidden = !capturer;
        }
        async function prendre(obtenir) {
            const moi = ++lot;
            el.setAttribute('aria-busy', 'true');
            try {
                const image = await reduire(await obtenir());
                if (moi !== lot) return;      // une autre image a été choisie, ou la note fermée
                neuve = image;
                peindre(image);
            } catch (e) { if (moi === lot) MH.toast('Cette image ne peut pas être lue.'); } finally { if (moi === lot) el.removeAttribute('aria-busy'); }
        }
        el.addEventListener('click', (e) => {
            const b = e.target.closest('[data-img]');
            if (!b) return;
            if (b.dataset.img === 'choisir') fichier.click();
            else if (b.dataset.img === 'capturer') prendre(capturer);
            else { lot++; neuve = avant ? null : undefined; peindre(''); bouton('choisir').focus(); }
        });
        fichier.addEventListener('change', () => { const f = fichier.files[0]; fichier.value = ''; if (f) prendre(async () => f); });

        return {
            el, prendre,
            valeur: () => neuve,
            present: () => (neuve === undefined ? avant : !!neuve),
            /** Coller une image dans le texte de la note la joint. */
            ecouterColler(zone) {
                zone.addEventListener('paste', (e) => {
                    const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'));
                    if (f) { e.preventDefault(); prendre(async () => f); }
                });
            },
            /** Repart de zéro, ou de l'image d'une note existante. */
            async poser(note, moyen) {
                const moi = ++lot;
                el.removeAttribute('aria-busy');
                capturer = moyen || null; neuve = undefined; avant = !!note?.image;
                peindre('');
                if (!avant) return;
                const r = await API.me.imageNote(note.id).catch(() => null);
                if (moi === lot && r?.image) peindre(r.image);
            },
        };
    }

    /** L'emplacement de l'image dans une carte ; `href` ramène à la page notée. */
    const figure = (n, href) => (n.image ? MH.html`<a class="note-image" href="${href}" data-note-image="${n.id}" title="Ouvrir la page"></a>` : '');

    const vue = new IntersectionObserver((entrees) => {
        for (const e of entrees) if (e.isIntersecting) { vue.unobserve(e.target); remplir(e.target); }
    }, { rootMargin: '300px' });
    async function remplir(a) {
        const r = await API.me.imageNote(a.dataset.noteImage).catch(() => null);
        // Une note reçue du PC garde son image là-bas : on le dit, sans trou.
        if (!r?.image) { a.textContent = 'Image indisponible ici'; return; }
        const img = new Image();
        img.alt = 'Image jointe à la note';
        img.src = r.image;
        a.replaceChildren(img);
    }
    /** Lit les images des cartes qui viennent d'être dessinées. */
    function peindre(racine) { racine.querySelectorAll('[data-note-image]').forEach((a) => vue.observe(a)); }

    window.MHNotesImage = { champ, figure, peindre };
})();
