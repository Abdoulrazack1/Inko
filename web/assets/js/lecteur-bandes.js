// lecteur-bandes.js — les bandes géantes en défilement (LEC-11)
//
// Un webtoon livre parfois un chapitre en quelques bandes de 15 000 à
// 30 000 px de haut. Deux choses cassaient :
//
//  · la place : en défilement, une planche était bornée à 88 % de l'écran
//    en hauteur. Mesuré sur une bande de 800 × 16 000 px, fenêtre
//    1100 × 900 : affichée en 40 × 792 px, illisible. Une planche plus
//    haute que deux fois sa largeur prend désormais toute la largeur de la
//    colonne (chapitre.js, `RATIO_BANDE`).
//  · la mémoire : une bande décodée pèse largeur × hauteur × 4 octets, soit
//    51 Mo pour 800 × 16 000, et le lecteur en gardait jusqu'à vingt.
//
// Une bande plus haute que `SEUIL` est donc découpée en tuiles de `TUILE` px,
// une toile chacune. Seules les tuiles proches de l'écran sont dessinées ;
// les autres sont vidées (toile de 0 × 0) en gardant leur place, grâce à
// leur `aspect-ratio`. Pour redessiner une tuile, l'image est relue (depuis
// le cache du navigateur), les tuiles attendues sont dessinées, puis elle
// est relâchée. La mémoire suit donc ce qu'on regarde, pas la longueur de
// la bande.
//
// `L` est l'état du lecteur, en LECTURE SEULE.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.bandes = function (L) {
    'use strict';

    const TUILE = 2048;            // hauteur d'une tuile, en pixels de l'image
    const SEUIL = 2 * TUILE;       // au-delà, la bande est découpée
    const MARGE = '150% 0px';      // tuiles dessinées : l'écran, et 1,5 écran autour

    /** Cette planche chargée est-elle une bande à découper ? */
    function aDecouper(img) {
        return L.readMode === 'scroll'
            && img.naturalWidth > 0
            && img.naturalHeight > SEUIL
            && img.naturalHeight / img.naturalWidth > L.RATIO_BANDE;
    }

    function dessiner(t, source) {
        const W = source.naturalWidth;
        const y = +t.dataset.y, h = +t.dataset.h;
        t.width = W;
        t.height = h;
        const ctx = t.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(source, 0, y, W, h, 0, 0, W, h);
        t.dataset.dessinee = '1';
    }
    function vider(t) {
        if (t.dataset.dessinee !== '1') return;
        t.width = 0;
        t.height = 0;
        delete t.dataset.dessinee;
    }

    /**
     * Remplace `img` (chargée) par sa bande découpée. Renvoie la bande et
     * l'observateur à libérer quand le chapitre est redessiné.
     */
    function decouper(img) {
        const W = img.naturalWidth, H = img.naturalHeight;
        const src = img.currentSrc || img.src;
        const bande = document.createElement('div');
        bande.className = 'reader-page-img reader-page-haute reader-bande loaded';
        bande.dataset.idx = img.dataset.idx;
        bande.dataset.page = img.dataset.page;
        bande.dataset.state = 'loaded';
        bande.dataset.src = src;
        bande.setAttribute('role', 'img');
        bande.setAttribute('aria-label', img.alt || `Page ${img.dataset.page}`);
        const tuiles = [];
        for (let y = 0; y < H; y += TUILE) {
            const t = document.createElement('canvas');
            const h = Math.min(TUILE, H - y);
            t.className = 'reader-tuile';
            t.width = 0;
            t.height = 0;
            t.dataset.y = y;
            t.dataset.h = h;
            t.style.aspectRatio = `${W} / ${h}`;
            t.setAttribute('aria-hidden', 'true');
            tuiles.push(t);
            bande.appendChild(t);
        }

        // L'image déjà décodée sert au premier dessin, puis elle est relâchée.
        let source = img;
        let lecture = null;
        const attente = new Set();
        const relire = () => {
            if (lecture) return;
            lecture = new Image();
            lecture.decoding = 'async';
            lecture.onload = () => {
                attente.forEach((t) => dessiner(t, lecture));
                attente.clear();
                lecture.removeAttribute('src');
                lecture = null;
            };
            // Hors ligne : les tuiles restent vides, la prochaine approche réessaie.
            lecture.onerror = () => { lecture = null; };
            lecture.src = src;
        };
        const io = new IntersectionObserver((entrees) => {
            for (const e of entrees) {
                if (!e.isIntersecting) { attente.delete(e.target); vider(e.target); continue; }
                if (e.target.dataset.dessinee === '1') continue;
                if (source) dessiner(e.target, source);
                else attente.add(e.target);
            }
            if (source) { source.removeAttribute('src'); source = null; }
            if (attente.size) relire();
        }, { rootMargin: MARGE });
        img.replaceWith(bande);
        tuiles.forEach((t) => io.observe(t));
        return { bande, observateur: io };
    }

    return { aDecouper, decouper, TUILE, SEUIL };
};
