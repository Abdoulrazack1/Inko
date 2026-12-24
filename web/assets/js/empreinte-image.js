// ============================================================
// empreinte-image.js — reconnaître une image déjà vue (DEC-12)
// ------------------------------------------------------------
// Chaque couverture, chaque planche est gardée sous forme d'une vignette de
// 24 points de large, en gris. Une capture d'écran la contient presque
// toujours avec autre chose autour, ou n'en montre qu'un morceau : on cherche
// donc la vignette DANS l'image, et l'image DANS la vignette.
//
// Les gris d'une planche se ressemblent tous (du blanc, des traits). Ce sont
// les CONTOURS qu'on compare : une même image donne 0,7 à 1, deux images
// différentes restent sous 0,4. Rien ne sort de l'appareil.
//
// Une image grise : { g: Uint8Array, l: largeur, h: hauteur }.
// ============================================================
(function () {
    'use strict';
    window.MH = window.MH || {};
    if (window.MHEmpreinte) return;

    const LARGE = 24;            // largeur d'une vignette
    const HAUT_MAX = 288;        // une bande de webtoon : douze fois sa largeur
    const COTE = 224;            // l'image cherchée est réduite à ce côté
    const SUR = 0.55, PROCHE = 0.4;
    const HASARD = 2;
    const MIN_POINTS = 120;      // un morceau plus petit ne dit plus rien

    // ── Réduire ──────────────────────────────────────────────

    /** Sommes cumulées : la moyenne de n'importe quel rectangle en quatre lectures. */
    function cumuler({ g, l, h }) {
        const s = new Float64Array((l + 1) * (h + 1));
        for (let y = 0; y < h; y++) {
            let ligne = 0;
            for (let x = 0; x < l; x++) {
                ligne += g[y * l + x];
                s[(y + 1) * (l + 1) + x + 1] = s[y * (l + 1) + x + 1] + ligne;
            }
        }
        return { s, l, h };
    }

    /** Le rectangle (x, y, w, H) ramené à cols × rows, par moyenne de zones. */
    function reduire({ s, l, h }, x, y, w, H, cols, rows) {
        const out = new Float32Array(cols * rows), p = l + 1;
        const X = Array.from({ length: cols + 1 }, (_, i) => Math.min(l, Math.max(0, Math.round(x + i * w / cols))));
        const Y = Array.from({ length: rows + 1 }, (_, i) => Math.min(h, Math.max(0, Math.round(y + i * H / rows))));
        for (let j = 0; j < rows; j++) {
            const a = Y[j] * p, b = Math.max(Y[j] + 1, Y[j + 1]) * p;
            if (b >= s.length) continue;
            for (let i = 0; i < cols; i++) {
                const c = Math.min(X[i], l - 1), d = Math.max(c + 1, X[i + 1]);
                out[j * cols + i] = (s[b + d] - s[a + d] - s[b + c] + s[a + c]) / ((d - c) * ((b - a) / p));
            }
        }
        return out;
    }

    /** Les bords unis (bandes noires, marges) n'aident pas à reconnaître : on les ôte. */
    function rogner({ g, l, h }) {
        let x0 = 0, y0 = 0, x1 = l, y1 = h;
        const uni = (n, lire) => {
            const c = lire(0), d = lire(n - 1);
            if (Math.abs(c - d) > 14) return false;
            let ecarts = 0;
            for (let i = 0; i < n; i++) if (Math.abs(lire(i) - c) > 14) ecarts++;
            return ecarts <= n * 0.03;
        };
        const ligne = (y) => uni(x1 - x0, (i) => g[y * l + x0 + i]), colonne = (x) => uni(y1 - y0, (i) => g[(y0 + i) * l + x]);
        while (y1 - y0 > h * 0.2 && ligne(y0)) y0++;
        while (y1 - y0 > h * 0.2 && ligne(y1 - 1)) y1--;
        while (x1 - x0 > l * 0.2 && colonne(x0)) x0++;
        while (x1 - x0 > l * 0.2 && colonne(x1 - 1)) x1--;
        return { x: x0, y: y0, l: x1 - x0, h: y1 - y0 };
    }

    /** La vignette à garder : { v, h }, ou null si l'image est unie ou minuscule. */
    function vignette(gris) {
        const { l, h } = gris;
        if (l < LARGE || h < 12) return null;
        const rows = Math.max(12, Math.min(HAUT_MAX, Math.round(LARGE * h / l)));
        // Une bande plus longue que le plafond garde son début, à la bonne échelle.
        const v = reduire(cumuler(gris), 0, 0, l, Math.min(h, rows * l / LARGE), LARGE, rows);
        let m = 0, e = 0;
        v.forEach((n) => { m += n; }); m /= v.length;
        v.forEach((n) => { e += (n - m) ** 2; });
        if (Math.sqrt(e / v.length) < 5) return null;
        return { v: Uint8Array.from(v, (n) => Math.round(n)), h: rows };
    }

    // ── Comparer ─────────────────────────────────────────────

    // Un trait noir pèserait autant que tout le reste du dessin : la racine
    // rapproche les écarts, et les plus petits (le bruit du JPEG) ne comptent pas.
    const doser = (n) => (n > 3 ? Math.sqrt(n - 3) : n < -3 ? -Math.sqrt(-n - 3) : 0);

    /** Les contours : pour chaque point, l'écart avec son voisin de droite et celui du dessous. */
    function contours(v, cols, rows) {
        const d = new Float32Array(cols * rows * 2);
        for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
            const i = y * cols + x;
            if (x + 1 < cols) d[2 * i] = doser(v[i + 1] - v[i]);
            if (y + 1 < rows) d[2 * i + 1] = doser(v[i + cols] - v[i]);
        }
        return { d, cols, rows };
    }

    /** L'énergie des contours, cumulée : celle de n'importe quel rectangle en quatre lectures. */
    function energie({ d, cols, rows }) {
        const g = new Float64Array(cols * rows);
        for (let i = 0; i < g.length; i++) g[i] = d[2 * i] ** 2 + d[2 * i + 1] ** 2;
        return cumuler({ g, l: cols, h: rows }).s;
    }

    /**
     * Prépare un motif : sa longueur, et la part de hasard dans son score. Dix
     * contours en place peuvent être une coïncidence, mille non : on retire donc
     * d'autant plus que le dessin a peu de contours.
     */
    function motif(v, cols, rows) {
        const m = contours(v, cols, rows);
        let un = 0, deux = 0;
        for (const n of m.d) { un += Math.abs(n); deux += n * n; }
        m.n = Math.sqrt(deux);
        m.hasard = un ? HASARD * m.n / un : 1;
        return m;
    }

    /**
     * Ressemblance du motif `m` posé en (ox, oy) sur `f`, de -1 à 1. Le bord
     * droit et le bas du motif n'ont pas de voisin : leur écart vaut zéro, et
     * l'énergie du fond s'y compte en trop. L'erreur est la même partout.
     */
    function accord(m, f, ox, oy) {
        let ab = 0;
        const a = m.d, b = f.d, large = 2 * m.cols;
        for (let y = 0; y < m.rows; y++) {
            const i = y * large, j = 2 * ((oy + y) * f.cols + ox);
            for (let x = 0; x < large; x++) ab += a[i + x] * b[j + x];
        }
        const p = f.cols + 1, haut = oy * p + ox, bas = (oy + m.rows) * p + ox;
        const e = f.e[bas + m.cols] - f.e[haut + m.cols] - f.e[bas] + f.e[haut];
        return e > 0 && m.n > 0 ? ab / (m.n * Math.sqrt(e)) - m.hasard : 0;
    }

    /** Un descripteur grossier, centré et ramené à une longueur de 1, pour trier vite. */
    const GC = 8, GR = 12;
    function grossier(v) {
        let m = 0;
        for (const n of v) m += n;
        m /= v.length;
        let e = 0;
        const o = Float32Array.from(v, (n) => { const d = n - m; e += d * d; return d; });
        const k = e > 0 ? 1 / Math.sqrt(e) : 0;
        for (let i = 0; i < o.length; i++) o[i] *= k;
        return { o, plat: Math.sqrt(e / v.length) < 6 };
    }

    /** Une vignette prête à être comparée (gardée sur l'objet, pour les recherches suivantes). */
    function preparer(it) {
        if (it._c) return it;
        const c = contours(it.v, LARGE, it.h);
        c.e = energie(c);
        const som = cumuler({ g: it.v, l: LARGE, h: it.h }), demi = Math.round(it.h / 2);
        const g = it.h / LARGE <= 2.2 ? grossier(reduire(som, 0, 0, LARGE, it.h, GC, GR)).o : null;
        const d = contours(reduire(som, 0, 0, LARGE, it.h, LARGE / 2, demi), LARGE / 2, demi);
        d.e = energie(d);
        Object.defineProperty(it, '_d', { value: d, enumerable: false });
        Object.defineProperty(it, '_c', { value: c, enumerable: false });
        Object.defineProperty(it, '_g', { value: g, enumerable: false });
        return it;
    }

    /** Les endroits de l'image où pourrait se trouver une vignette de proportion `r`. */
    function fenetres(som, r) {
        const { l, h } = som, sorties = [];
        const wMax = Math.min(l, h / r), wMin = Math.max(LARGE, Math.min(l, h) * 0.28);
        for (let w = wMax; w >= wMin; w *= 0.88) {
            const H = w * r, px = Math.max(2, w * 0.09), py = Math.max(2, H * 0.07);
            const nx = Math.ceil((l - w) / px), ny = Math.ceil((h - H) / py);
            for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
                const x = nx ? (l - w) * i / nx : 0, y = ny ? (h - H) * j / ny : 0;
                const { o, plat } = grossier(reduire(som, x, y, w, H, GC, GR));
                if (!plat) sorties.push({ x, y, w, h: H, o });
            }
        }
        return sorties;
    }

    /** Affine l'endroit trouvé : quelques points de côté, un peu plus grand ou plus petit. */
    function affiner(som, it, z) {
        let mieux = { score: -1 };
        const juger = (x, y, w) => {
            const H = w * it.h / LARGE;
            if (x < -w * 0.02 || y < -H * 0.02 || x + w > som.l + w * 0.02 || y + H > som.h + H * 0.02) return;
            const s = accord(motif(reduire(som, x, y, w, H, LARGE, it.h), LARGE, it.h), it._c, 0, 0);
            if (s > mieux.score) mieux = { score: s, x, y, w, h: H };
        };
        juger(z.x, z.y, z.w);
        for (let pas = z.w * 0.045; pas > z.w * 0.008; pas /= 2) {
            const { x, y, w } = mieux.w ? mieux : z;
            for (const dw of [-pas, 0, pas]) for (const dx of [-pas, 0, pas]) for (const dy of [-pas, 0, pas]) juger(x + dx - dw / 2, y + dy - dw / 2, w + dw);
        }
        return mieux;
    }

    const respirer = () => new Promise((ok) => { setTimeout(ok, 0); });

    /**
     * Cherche `gris` parmi `items` ({ v, h, … }). Rend les plus ressemblants
     * d'abord : { item, score, sur, zone }, où `zone` (en parts de l'image, de
     * 0 à 1) dit où l'œuvre a été reconnue.
     */
    async function chercher(gris, items, /** @type {any} */ { avancer, arret, combien = 8 } = {}) {
        const cadre = rogner(gris), som = cumuler(gris);
        const pistes = [];
        const garder = (p) => { pistes.push(p); if (pistes.length > 400) { pistes.sort((a, b) => b.vite - a.vite); pistes.length = 120; } };

        // 1. L'œuvre est quelque part dans l'image. Une grille de fenêtres par proportion.
        const parRatio = new Map();
        const pour = (r) => { const k = Math.round(r * 16) / 16; if (!parRatio.has(k)) parRatio.set(k, fenetres(som, k)); return parRatio.get(k); };
        // 2. L'image est un morceau de l'œuvre : elle glisse sur la vignette, à plusieurs tailles.
        const motifs = [], esquisses = [];
        const couper = (cols, rows) => motif(reduire(som, cadre.x, cadre.y, cadre.l, cadre.h, cols, rows), cols, rows);
        for (let cols = LARGE; cols >= 10; cols -= 2) {
            const rows = Math.round(cols * cadre.h / cadre.l);
            if (rows < 6 || cols * rows < MIN_POINTS) continue;
            motifs.push(couper(cols, rows));
            esquisses.push(couper(cols / 2, Math.round(rows / 2)));
        }
        /** Le meilleur accord d'une série de motifs qu'on fait glisser sur `f`. */
        const glisser = (liste, f) => {
            let mieux = { s: 0 };
            for (const mo of liste) {
                for (let y = 0; y <= f.rows - mo.rows; y++) for (let x = 0; x <= f.cols - mo.cols; x++) {
                    const s = accord(mo, f, x, y);
                    if (s > mieux.s) mieux = { s, x, y, mo };
                }
            }
            return mieux;
        };
        /** Le morceau tombe rarement pile sur la grille : on l'essaie entre deux points, et un peu plus grand. */
        const caler = (g, f) => {
            const cols = g.mo.cols - 1, rows = g.mo.rows - 1;
            let mieux = g.s;
            for (const k of [0.95, 0.975, 1, 1.025, 1.05]) for (const fx of [0, 0.33, 0.67]) for (const fy of [0, 0.33, 0.67]) {
                const pas = cadre.l * k / g.mo.cols;
                const mo = motif(reduire(som, cadre.x + fx * pas, cadre.y + fy * pas, cols * pas, rows * pas, cols, rows), cols, rows);
                for (const x of [g.x, g.x + 1]) for (const y of [g.y, g.y + 1]) if (x + cols <= f.cols && y + rows <= f.rows) mieux = Math.max(mieux, accord(mo, f, x, y));
            }
            return mieux;
        };
        const part = { x: cadre.x, y: cadre.y, w: cadre.l, h: cadre.h };

        const ebauches = [];   // l'essai à demi-taille coûte seize fois moins : il choisit qui mérite l'autre
        let t = performance.now(), n = 0;
        for (const it of items) {
            if (arret?.aborted) return [];
            preparer(it);
            if (it._g) {
                let m = 0, ou = null;
                for (const f of pour(it.h / LARGE)) {
                    let s = 0;
                    for (let i = 0; i < f.o.length; i++) s += f.o[i] * it._g[i];
                    if (s > m) { m = s; ou = f; }
                }
                if (ou && m > 0.55) garder({ it, vite: m, z: ou });
            }
            if (motifs.length) ebauches.push({ it, s: glisser(esquisses, it._d).s });
            n++;
            if (performance.now() - t > 14) { avancer?.(n, items.length); await respirer(); t = performance.now(); }
        }
        for (const { it } of ebauches.sort((a, b) => b.s - a.s).slice(0, Math.max(150, items.length * 0.05))) {
            const g = glisser(motifs, it._c), s = g.s > PROCHE - 0.15 ? caler(g, it._c) : 0;
            if (s > PROCHE) garder({ it, vite: 0.6 + s, score: s, z: part });
            if (performance.now() - t > 14) { await respirer(); t = performance.now(); }
        }
        if (arret?.aborted) return [];
        const meilleurs = new Map();
        for (const p of pistes.sort((a, b) => b.vite - a.vite).slice(0, 120)) {
            const r = p.score != null ? { score: p.score, ...p.z } : affiner(som, p.it, p.z);
            const deja = meilleurs.get(p.it);
            if (!deja || r.score > deja.score) meilleurs.set(p.it, r);
            if (performance.now() - t > 14) { await respirer(); t = performance.now(); }
        }
        avancer?.(items.length, items.length);
        const tete = Math.max(0, ...[...meilleurs.values()].map((r) => r.score));
        // Une fois l'œuvre reconnue sans doute possible, les vagues ressemblances n'apprennent rien.
        const bas = tete >= SUR ? Math.max(PROCHE, tete - 0.25) : PROCHE;
        return [...meilleurs].filter(([, r]) => r.score >= bas).sort((a, b) => b[1].score - a[1].score).slice(0, combien)
            .map(([item, r]) => ({ item, score: r.score, sur: r.score >= SUR, zone: { x: r.x / som.l, y: r.y / som.h, l: r.w / som.l, h: r.h / som.h } }));
    }

    // ── Dans le navigateur ───────────────────────────────────

    /** Une image du navigateur (img, bitmap, canvas) en gris, réduite. */
    function gris(source, cote = COTE) {
        const L = source.naturalWidth || source.width, H = source.naturalHeight || source.height;
        if (!L || !H) return null;
        const k = Math.min(1, cote / Math.min(L, H), 8 * cote / Math.max(L, H));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(L * k)); c.height = Math.max(1, Math.round(H * k));
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.imageSmoothingQuality = 'medium';
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);   // un PNG transparent se lit sur du blanc
        ctx.drawImage(source, 0, 0, c.width, c.height);
        const p = ctx.getImageData(0, 0, c.width, c.height).data, g = new Uint8Array(c.width * c.height);
        for (let i = 0; i < g.length; i++) g[i] = (p[i * 4] * 77 + p[i * 4 + 1] * 150 + p[i * 4 + 2] * 29) >> 8;
        return { g, l: c.width, h: c.height };
    }

    /** La vignette d'une image déjà affichée, ou null (autre domaine, image unie). */
    function deImage(img) {
        try { const x = gris(img, 96); return x && vignette(x); } catch (e) { return null; }
    }

    window.MHEmpreinte = { LARGE, SUR, PROCHE, gris, vignette, deImage, rogner, chercher };
})();
