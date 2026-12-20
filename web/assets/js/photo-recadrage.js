// photo-recadrage.js — recadrer une photo de profil avant de l'envoyer (CPT-14)
//
// La photo choisie s'affiche dans un carré : on la fait glisser (doigt,
// souris ou flèches du clavier) et on règle le zoom. Le navigateur produit
// ensuite une image de 256 × 256, en WebP si possible : le hub ne reçoit
// jamais la photo d'origine, qui peut peser plusieurs mégaoctets et porter
// des données de lieu (EXIF).
(function () {
    'use strict';
    if (window.MHRecadrage) return;
    const COTE = 256;          // côté de l'image produite
    const ZOOM_MAX = 4;

    /**
     * Le cadrage borné : l'image couvre toujours tout le carré.
     * @param {{l:number,h:number}} img  taille de l'image
     * @param {number} vue  côté du carré affiché
     * @param {{zoom:number,x:number,y:number}} c  zoom ≥ 1, décalage du centre en pixels de la vue
     */
    function borner(img, vue, c) {
        const base = vue / Math.min(img.l, img.h);          // zoom 1 : le petit côté remplit le carré
        const z = Math.min(ZOOM_MAX, Math.max(1, Number(c.zoom) || 1));
        const l = img.l * base * z, h = img.h * base * z;
        const mx = (l - vue) / 2, my = (h - vue) / 2;
        return { zoom: z, x: Math.max(-mx, Math.min(mx, c.x || 0)), y: Math.max(-my, Math.min(my, c.y || 0)), l, h };
    }

    /** La zone de l'image d'origine à copier dans le carré produit. */
    function source(img, vue, c) {
        const b = borner(img, vue, c);
        const echelle = img.l / b.l;                         // pixels d'origine par pixel de vue
        const cote = vue * echelle;
        const sx = (b.l / 2 - b.x - vue / 2) * echelle;
        const sy = (b.h / 2 - b.y - vue / 2) * echelle;
        return { sx, sy, cote };
    }

    function chargerImage(fichier) {
        return new Promise((ok, ko) => {
            const url = URL.createObjectURL(fichier);
            const im = new Image();
            im.onload = () => ok({ im, url });
            im.onerror = () => { URL.revokeObjectURL(url); ko(new Error('Image illisible')); };
            im.src = url;
        });
    }

    function produire(im, vue, c) {
        const s = source({ l: im.naturalWidth, h: im.naturalHeight }, vue, c);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = COTE;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(im, s.sx, s.sy, s.cote, s.cote, 0, 0, COTE, COTE);
        const webp = canvas.toDataURL('image/webp', 0.85);
        return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.88);
    }

    /**
     * Ouvre le recadrage. Résout l'adresse `data:` produite, ou null si on annule.
     * @param {File|Blob} fichier
     */
    async function ouvrir(fichier) {
        const MH = window.MH;
        if (!fichier || !/^image\//.test(fichier.type || '')) { MH.toast('Choisis une image (JPEG, PNG ou WebP).'); return null; }
        let charge;
        try { charge = await chargerImage(fichier); } catch (e) { MH.toast('Cette image ne s’ouvre pas.'); return null; }
        const { im, url } = charge;
        const img = { l: im.naturalWidth, h: im.naturalHeight };
        const corps = document.createElement('div');
        corps.className = 'recadrage';
        corps.innerHTML = MH.html`<div class="recadrage-vue" tabindex="0" role="img" aria-label="Aperçu du recadrage. Flèches pour déplacer, plus et moins pour zoomer.">
                <img class="recadrage-img" alt="" draggable="false" src="${url}">
            </div>
            <label class="recadrage-zoom">Zoom <input type="range" min="1" max="${ZOOM_MAX}" step="0.01" value="1" aria-label="Zoom"></label>
            <p class="recadrage-note">Fais glisser la photo pour choisir ce qui reste dans le cercle.</p>`.toString();
        const vueEl = corps.querySelector('.recadrage-vue'), imEl = corps.querySelector('img'), zoomEl = corps.querySelector('input');
        let c = { zoom: 1, x: 0, y: 0 };
        const vue = () => vueEl.clientWidth || 260;
        const peindre = () => {
            const b = borner(img, vue(), c);
            c = { zoom: b.zoom, x: b.x, y: b.y };
            imEl.style.width = b.l + 'px';
            imEl.style.height = b.h + 'px';
            imEl.style.transform = `translate(${(vue() - b.l) / 2 + b.x}px, ${(vue() - b.h) / 2 + b.y}px)`;
            zoomEl.value = String(b.zoom);
        };
        let tire = null;
        vueEl.addEventListener('pointerdown', (e) => { tire = { x: e.clientX, y: e.clientY, cx: c.x, cy: c.y }; vueEl.setPointerCapture(e.pointerId); });
        vueEl.addEventListener('pointermove', (e) => { if (!tire) return; c = { ...c, x: tire.cx + e.clientX - tire.x, y: tire.cy + e.clientY - tire.y }; peindre(); });
        const lacher = () => { tire = null; };
        vueEl.addEventListener('pointerup', lacher);
        vueEl.addEventListener('pointercancel', lacher);
        vueEl.addEventListener('wheel', (e) => { e.preventDefault(); c = { ...c, zoom: c.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08) }; peindre(); }, { passive: false });
        vueEl.addEventListener('keydown', (e) => {
            const pas = e.shiftKey ? 40 : 10;
            const d = { ArrowLeft: [pas, 0], ArrowRight: [-pas, 0], ArrowUp: [0, pas], ArrowDown: [0, -pas] }[e.key];
            if (d) { e.preventDefault(); c = { ...c, x: c.x + d[0], y: c.y + d[1] }; peindre(); return; }
            if (e.key === '+' || e.key === '=') { e.preventDefault(); c = { ...c, zoom: c.zoom + 0.1 }; peindre(); }
            if (e.key === '-') { e.preventDefault(); c = { ...c, zoom: c.zoom - 0.1 }; peindre(); }
        });
        zoomEl.addEventListener('input', () => { c = { ...c, zoom: Number(zoomEl.value) }; peindre(); });

        return new Promise((ok) => {
            let fini = false;
            const finir = (v) => { if (fini) return; fini = true; URL.revokeObjectURL(url); ok(v); };
            MH.feuille({
                titre: 'Recadrer la photo', hauteur: 'edition', contenu: corps,
                actions: [
                    { libelle: 'Annuler', onClick: (f) => { finir(null); f.fermer(); } },
                    // `finir` d'abord : fermer la feuille appelle `onFermeture`, qui résoudrait null.
                    { libelle: 'Utiliser cette photo', principal: true, onClick: (f) => { finir(produire(im, vue(), c)); f.fermer(); } },
                ],
                onFermeture: () => finir(null),
            });
            requestAnimationFrame(() => { peindre(); vueEl.focus({ preventScroll: true }); });
        });
    }

    window.MHRecadrage = { ouvrir, _interne: { borner, source, COTE } };
})();
