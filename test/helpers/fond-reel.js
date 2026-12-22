// Le contraste d'un texte posé sur une image. axe ne sait pas le mesurer (il
// rend « incomplet ») : on photographie l'endroit exact du texte, rendu
// transparent, et l'on compare l'encre aux points extrêmes qui restent dessous.
'use strict';

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} sel  le texte à mesurer
 * @returns {Promise<number>} le rapport de contraste le plus faible
 */
async function pireContraste(page, sel) {
    const l = page.locator(sel).first();
    // L'encre telle qu'elle est écrite, transparence comprise.
    const encre = await l.evaluate((e) => {
        const c = document.createElement('canvas'); c.width = c.height = 1;
        const x = /** @type {any} */ (c.getContext('2d'));
        x.fillStyle = getComputedStyle(e).color; x.fillRect(0, 0, 1, 1);
        return [...x.getImageData(0, 0, 1, 1).data];
    });
    const feuille = await page.addStyleTag({ content: `${sel}, ${sel} * { color: transparent !important; background: none !important; border-color: transparent !important; }` });
    // La place des mots, pas celle de la boîte : un titre court ne va pas au bout.
    const clip = await l.evaluate((e) => {
        const p = document.createRange(); p.selectNodeContents(e);
        const r = p.getBoundingClientRect(), b = e.getBoundingClientRect();   // un résumé coupé dépasse de sa boîte
        const g = Math.max(r.left, b.left), h = Math.max(r.top, b.top);
        return { x: g, y: h, width: Math.min(r.right, b.right) - g, height: Math.min(r.bottom, b.bottom) - h };
    });
    const image = (await page.screenshot({ animations: 'disabled', clip })).toString('base64');
    await feuille.evaluate((e) => /** @type {any} */ (e).remove());
    return page.evaluate(async ([src, [r, v, b, a]]) => {
        const i = new Image(); i.src = 'data:image/png;base64,' + src; await i.decode();
        const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
        const x = /** @type {any} */ (c.getContext('2d')); x.drawImage(i, 0, 0);
        const px = x.getImageData(0, 0, c.width, c.height).data;
        const lin = (n) => { n /= 255; return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; };
        const lum = (t) => 0.2126 * lin(t[0]) + 0.7152 * lin(t[1]) + 0.0722 * lin(t[2]);
        // Un centième est écarté à chaque bout : le bord d'un voisin qui touche la ligne.
        const points = [];
        for (let o = 0; o < px.length; o += 4) { const t = [px[o], px[o + 1], px[o + 2]]; points.push([lum(t), t]); }
        points.sort((a, b) => a[0] - b[0]);
        // Le plus clair pour une encre claire, le plus sombre pour une encre sombre : le pire des deux.
        return Math.min(...[0.01, 0.99].map((q) => {
            const [fond, t] = points[Math.floor(points.length * q)];
            const pose = lum([r, v, b].map((n, k) => n * (a / 255) + t[k] * (1 - a / 255)));
            return (Math.max(pose, fond) + 0.05) / (Math.min(pose, fond) + 0.05);
        }));
    }, /** @type {[string, number[]]} */ ([image, encre]));
}

module.exports = { pireContraste };
