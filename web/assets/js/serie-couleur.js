// ============================================================
// serie-couleur.js — la teinte de la couverture, posée sur la fiche (UXD-09)
// ------------------------------------------------------------
// Chaque fiche avait le même fond. La couverture est le seul objet en
// couleur de l'écran : on en lit la teinte, et le haut de la page la reprend
// en sourdine.
//
// On ne garde de l'image que deux nombres — un angle et une saturation. La
// CLARTÉ, elle, vient du thème (serie.css) : le fond reste à un pas du fond
// de page quelle que soit la couverture, donc le texte garde son contraste
// sans qu'il faille le recalculer.
// ============================================================
(function () {
    'use strict';

    /** sRGB (0-255) → OKLab. Formules de Björn Ottosson. */
    function oklab(r, v, b) {
        const lin = (x) => { const c = x / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
        const R = lin(r), V = lin(v), B = lin(b);
        const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * V + 0.0514459929 * B);
        const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * V + 0.1073969566 * B);
        const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * V + 0.6299787005 * B);
        return [
            0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
        ];
    }

    const TRANCHES = 24;

    /**
     * La teinte qui porte l'image. Une moyenne de tous les points donnerait
     * du brun à presque toutes les couvertures : on range les points par
     * teinte, pesés par leur saturation, et l'on garde la tranche la plus
     * lourde. Les noirs et les blancs ne votent pas.
     * @param {ArrayLike<number>} px  RVBA, comme `ImageData.data`
     * @returns {{ h: number, c: number } | null}  null : image en noir et blanc
     */
    function teinteDe(px) {
        const poids = new Float64Array(TRANCHES), A = new Float64Array(TRANCHES), B = new Float64Array(TRANCHES);
        let vus = 0, total = 0;
        for (let i = 0; i + 3 < px.length; i += 4) {
            if (px[i + 3] < 128) continue;
            vus++;
            const [L, a, b] = oklab(px[i], px[i + 1], px[i + 2]);
            const c = Math.hypot(a, b);
            if (L < 0.18 || L > 0.95 || c < 0.03) continue;
            const t = Math.floor(((Math.atan2(b, a) / (2 * Math.PI) + 1) % 1) * TRANCHES) % TRANCHES;
            poids[t] += c; A[t] += a * c; B[t] += b * c; total += c;
        }
        // Moins d'un centième de saturation moyenne : une planche en noir et
        // blanc, dont le grain du papier ne fait pas une couleur.
        if (!vus || total / vus < 0.01) return null;
        // Une teinte à cheval sur deux tranches compte avec ses voisines.
        const voisin = (t, d) => (t + d + TRANCHES) % TRANCHES;
        const somme = (T, t) => T[voisin(t, -1)] + T[t] + T[voisin(t, 1)];
        let meilleure = 0;
        for (let t = 1; t < TRANCHES; t++) if (somme(poids, t) > somme(poids, meilleure)) meilleure = t;
        const p = somme(poids, meilleure), a = somme(A, meilleure) / p, b = somme(B, meilleure) / p;
        return { h: Math.round((Math.atan2(b, a) * 180 / Math.PI + 360) % 360), c: Math.round(Math.hypot(a, b) * 1000) / 1000 };
    }

    function lire(img) {
        try {
            const c = document.createElement('canvas');
            c.width = 32; c.height = 48;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(img, 0, 0, c.width, c.height);
            return teinteDe(ctx.getImageData(0, 0, c.width, c.height).data);
        } catch (e) { return null; }   // image d'un autre domaine : le navigateur refuse la lecture
    }

    /** Pose la teinte sur `zone` dès que `img` est là, et la retire si l'image change pour une autre sans couleur. */
    function teinter(zone, img) {
        if (!zone || !img) return;
        const poser = () => {
            const t = img.naturalWidth ? lire(img) : null;
            zone.classList.toggle('teintee', !!t);
            if (!t) return;
            zone.style.setProperty('--teinte-h', String(t.h));
            // Une couverture fluo ne rend pas la page fluo.
            zone.style.setProperty('--teinte-c', String(Math.min(t.c, 0.13)));
        };
        if (img.complete) poser();
        img.addEventListener('load', poser);
    }

    window.MHCouleur = { teinteDe, teinter };
})();
