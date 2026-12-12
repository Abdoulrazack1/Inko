// lecteur-recadrage.js — recadrage des marges blanches des planches
//
// Sorti de chapitre.js (ARC-02). `L` est l'état du lecteur, en LECTURE SEULE :
// ces fonctions le consultent, seul chapitre.js le modifie.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.recadrage = function (L) {
    'use strict';

    // ── Recadrage des marges (audit AMEL-17) ─────────────────
    // Beaucoup de scans arrivent avec une bordure blanche ou noire qui peut
    // manger 10 à 15 % de la hauteur utile — sensible sur un écran étroit, où
    // c'est justement la surface qui manque.
    //
    // Trois décisions qui font tenir la fonctionnalité :
    //
    //  · OPTION, décochée par défaut. Un recadrage automatique qui se trompe
    //    ampute une planche ; ce n'est pas un défaut acceptable par défaut.
    //  · Analyse sur une vignette de 64 px de large, pas sur l'image pleine.
    //    Décoder 326 pages en pleine résolution coûterait plus que le gain.
    //    Une marge est une zone uniforme : 64 px suffisent à la trouver.
    //  · Garde-fou : si la zone de contenu détectée couvre moins de la moitié
    //    de l'image, on ne recadre PAS. Une page très claire (planche de neige,
    //    fond blanc volontaire) serait sinon massacrée. Mieux vaut ne rien
    //    faire que mutiler.
    //
    // Les images passent par /api/img, donc même origine : le canvas n'est pas
    // « teinté » et reste lisible.
    const CROP_KEY = 'reader_autocrop';
    const cropCache = new Map();   // src → {top,right,bottom,left} en %

    function autoCropActif() { return window.Storage?.getPref(CROP_KEY) === '1'; }

    function armerRecadrage(im) {
        if (!autoCropActif()) { im.style.clipPath = ''; im.style.margin = ''; return; }
        const appliquer = () => {
            const connu = cropCache.get(im.src);
            if (connu) return appliquerRecadrage(im, connu);
            const m = mesurerMarges(im);
            if (m) { cropCache.set(im.src, m); appliquerRecadrage(im, m); }
        };
        if (im.complete && im.naturalWidth) appliquer();
        else im.addEventListener('load', appliquer, { once: true });
    }

    function appliquerRecadrage(im, m) {
        im.style.clipPath = `inset(${m.top}% ${m.right}% ${m.bottom}% ${m.left}%)`;
        // clip-path masque sans réduire la place occupée : on rattrape avec des
        // marges négatives, sinon la page garderait le vide qu'on vient de
        // cacher et le recadrage ne servirait à rien.
        im.style.marginTop    = `-${m.top}%`;
        im.style.marginBottom = `-${m.bottom}%`;
    }

    function mesurerMarges(im) {
        try {
            const L = 64;
            const H = Math.max(1, Math.round(L * (im.naturalHeight / im.naturalWidth)));
            const c = document.createElement('canvas');
            c.width = L; c.height = H;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(im, 0, 0, L, H);
            const d = ctx.getImageData(0, 0, L, H).data;

            // Une ligne/colonne est « marge » si TOUS ses pixels sont proches
            // du blanc ou du noir. On compare à la teinte du coin supérieur
            // gauche, qui donne la couleur de fond réelle de ce scan.
            const fond = [d[0], d[1], d[2]];
            const proche = (i) => Math.abs(d[i] - fond[0]) < 18
                && Math.abs(d[i + 1] - fond[1]) < 18 && Math.abs(d[i + 2] - fond[2]) < 18;
            const ligneVide = (y) => { for (let x = 0; x < L; x++) if (!proche((y * L + x) * 4)) return false; return true; };
            const colVide   = (x) => { for (let y = 0; y < H; y++) if (!proche((y * L + x) * 4)) return false; return true; };

            let haut = 0;   while (haut < H && ligneVide(haut)) haut++;
            let bas  = 0;   while (bas < H - haut && ligneVide(H - 1 - bas)) bas++;
            let gauche = 0; while (gauche < L && colVide(gauche)) gauche++;
            let droite = 0; while (droite < L - gauche && colVide(L - 1 - droite)) droite++;

            const hUtile = H - haut - bas, lUtile = L - gauche - droite;
            if (hUtile < H * 0.5 || lUtile < L * 0.5) return null;   // garde-fou
            const m = {
                top: +(haut / H * 100).toFixed(2), bottom: +(bas / H * 100).toFixed(2),
                left: +(gauche / L * 100).toFixed(2), right: +(droite / L * 100).toFixed(2),
            };
            // Moins de 1,5 % de marge : le gain ne vaut pas le décalage.
            if (m.top + m.bottom + m.left + m.right < 1.5) return null;
            return m;
        } catch (e) {
            // Canvas teinté (image d'une autre origine) ou décodage impossible :
            // on renonce silencieusement, l'image reste telle quelle.
            return null;
        }
    }

    // Échec de chargement : bascule éco → sinon bouton Réessayer
    window.imgFail = function (img) {
        const p = L.pages[+img.dataset.idx];
        if (!p) return;
        // Audit PERF-08 : les pages passent désormais par /api/img. Si le
        // proxy refuse l'hôte (403 : CDN non déclaré par l'extension, voir
        // `imageHosts`), on retombe sur l'URL DIRECTE plutôt que de laisser un
        // trou dans le chapitre. C'est un compromis assumé et non un oubli :
        // l'utilisateur voit sa page, mais son adresse IP part chez la source.
        // La correction propre est de déclarer l'hôte côté extension — le
        // message de console dit lequel.
        if (!img.dataset.triedDirect && /\/api\/img\?/.test(img.src)) {
            img.dataset.triedDirect = '1';
            const brute = window.Storage?.getPref('quality') === 'saver' ? (p.urlSaver || p.url) : p.url;
            try {
                console.warn('[inko] proxy d’images refusé pour', new URL(brute).hostname,
                    '— chargement direct. Ajoute cet hôte à `imageHosts` de l’extension.');
            } catch (e) { /* URL illisible */ }
            img.src = brute;
            return;
        }
        if (!img.dataset.triedSaver && p.urlSaver) {
            // Le repli « qualité éco » posait l'URL brute, rouvrant en direct
            // la connexion que pageSrc venait de faire passer par le proxy.
            const replique = MH.proxify ? MH.proxify(p.urlSaver) : p.urlSaver;
            if (img.src !== replique) {
                img.dataset.triedSaver = '1';
                img.src = replique;
                return;
            }
        }
        if (img.nextElementSibling?.classList.contains('reader-img-fail')) return;
        const div = document.createElement('div');
        div.className = 'reader-img-fail';
        div.innerHTML = `<div class="reader-img-fail-msg">Page ${+img.dataset.idx + 1} introuvable</div>
            <button class="btn btn-secondary btn-sm">Réessayer</button>`;
        div.querySelector('button').onclick = () => {
            delete img.dataset.triedSaver;
            div.remove();
            img.style.display = '';
            img.dataset.state = '';        // repasse en « à charger » (défilement virtualisé)
            img.removeAttribute('src');
            L.enqueueLoad(img);              // repasse par la file bornée
        };
        img.style.display = 'none';
        img.after(div);
    };

    return { CROP_KEY, armerRecadrage, autoCropActif, cropCache };
};
