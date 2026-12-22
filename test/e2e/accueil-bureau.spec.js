// UXD-73, UXD-80 : « Reprendre » — la lecture en cours en grand, dans le décor de
// sa couverture ; les suivantes en cartes dessous.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
const IMG = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#2e5b60"/><circle cx="100" cy="80" r="40" fill="#fff"/></svg>')}`;

const boite = (l) => l.boundingBox();
async function reprises(page, noms, sansImage = -1) {
    await passerPremierLancement(page, { consentement: true });
    const progres = Object.fromEntries(noms.map((_, i) => ['ab' + i, { chapterId: 'c' + i, chapter: String(i + 1), page: 4, totalPages: 20, source: 'mangadex', updatedAt: new Date(Date.now() - i * 36e5).toISOString() }]));
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: noms.map((title, i) => ({ mangaId: 'ab' + i, title, source: 'mangadex', status: 'reading', cover: i === sansImage ? '' : IMG })) }));
    await page.route(/\/me\/progress(\?|$)/, (r) => r.fulfill({ json: progres }));
    await page.route(/\/mangas\/ab\d(\?|$)/, (r) => r.fulfill({ json: { id: 'ab1', title: 'Sans image', cover: '' } }));
    return progres;
}

test('au bureau : une grande couverture entière sur son décor, quatre cartes dessous', async ({ page }) => {
    await reprises(page, ['Le Passeur de lune et les sept îles du bout du monde', 'Sans image', 'Troisième', 'Quatrième', 'Cinquième', 'Sixième'], 1);
    await page.goto('/accueil.html');
    const une = page.locator('.rep-une'), rangees = page.locator('.rep-ligne');
    await expect(rangees).toHaveCount(4);
    const image = await boite(une.locator('.rep-ouvrir img'));
    expect(Math.round(image.width / image.height * 100)).toBe(67);   // une couverture entière, pas une tranche
    // Les quatre cartes tiennent sur une ligne, sous le grand bloc et à sa largeur.
    const [grand, suite] = [await boite(une), await boite(page.locator('.rep-suite'))];
    expect(suite.y).toBeGreaterThan(grand.y + grand.height);
    expect(Math.round(suite.width)).toBe(Math.round(grand.width));
    expect(suite.height).toBeLessThan(110);
    await expect(rangees.first().locator('img')).toHaveCount(0);
    expect(await rangees.first().locator('.rep-couv').evaluate((l) => getComputedStyle(l).backgroundImage)).toContain('radial-gradient');
    // Chaque rangée ouvre SA lecture ; le grand bouton ne change jamais de série.
    await expect(page.getByRole('link', { name: 'Reprendre Troisième, Chap. 3 · page 4 / 20' })).toHaveAttribute('href', /ab2/);
    await rangees.nth(1).hover();
    await expect(page.locator('.rep-lire')).toHaveAttribute('href', /ab0/);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    // « Nouveaux chapitres » commence avant le bas de l'écran.
    expect((await boite(une)).y + (await boite(une)).height).toBeLessThan(500);
    expect((await boite(page.locator('#shelfNew'))).y).toBeLessThan(720);
});

test('le texte se lit sur la couverture la plus claire', async ({ page }) => {
    // Une couverture toute blanche : le pire fond pour un texte blanc.
    const blanc = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#fff"/></svg>')}`;
    await reprises(page, ['Une couverture blanche']);
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [{ mangaId: 'ab0', title: 'Une couverture blanche', source: 'mangadex', status: 'reading', cover: blanc }] }));
    for (const [width, height] of [[1280, 800], [390, 844]]) {
        await page.setViewportSize({ width, height });
        await page.goto('/accueil.html');
        await expect(page.locator('.rep-une .rep-titre')).toBeVisible();
        await page.waitForTimeout(300);
        // Le fond réel sous chaque ligne : la capture, texte rendu transparent.
        await page.addStyleTag({ content: '.rep-une .rep-texte > * { color: transparent !important; }' });
        for (const sel of ['.rep-titre', '.rep-ou', '.rep-quand']) {
            const l = page.locator(`.rep-une ${sel}`);
            const b64 = (await l.screenshot({ animations: 'disabled' })).toString('base64');
            const pire = await page.evaluate(async (src) => {
                const i = new Image(); i.src = 'data:image/png;base64,' + src; await i.decode();
                const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
                const x = /** @type {any} */ (c.getContext('2d')); x.drawImage(i, 0, 0);
                const px = x.getImageData(0, 0, c.width, c.height).data;
                const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
                const lum = (r, v, b) => 0.2126 * lin(r) + 0.7152 * lin(v) + 0.0722 * lin(b);
                let max = 0;
                // Les lignes ne dépassent pas les deux premiers tiers du bloc : on lit là où est le texte.
                for (let y = 0; y < c.height; y++) for (let k = 0; k < Math.min(c.width, 420); k += 3) { const o = (y * c.width + k) * 4; max = Math.max(max, lum(px[o], px[o + 1], px[o + 2])); }
                // Le texte secondaire : blanc à 84 % posé sur ce fond.
                const fond = max, encre = fond + (1 - fond) * 0.66;
                return (encre + 0.05) / (fond + 0.05);
            }, b64);
            expect(pire, `${sel} en ${width} px`).toBeGreaterThanOrEqual(4.5);
        }
    }
});

test('au téléphone : le bouton sous le pouce, rien ne déborde', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await reprises(page, ['Le Passeur de lune et les sept îles du bout du monde, édition complète', 'Deuxième']);
    await page.goto('/accueil.html');
    const [bloc, image, lire, plus] = await (async () => {
        await expect(page.locator('.rep-lire')).toBeVisible();
        return Promise.all(['.rep-une', '.rep-ouvrir img', '.rep-lire', '.rep-une .df-plus'].map((s) => boite(page.locator(s))));
    })();
    // Une affiche : l'image remplit le bloc, posé dans la marge de la page.
    expect(Math.round(bloc.x)).toBe(16);
    expect(Math.round(bloc.width)).toBe(358);
    expect([Math.round(image.width), Math.round(image.height)]).toEqual([358, Math.round(bloc.height)]);
    expect(lire.width).toBeGreaterThan(250);
    expect(lire.height).toBeGreaterThanOrEqual(44);
    expect(lire.y + lire.height).toBeLessThan(844 - 64);   // au-dessus de la barre du bas
    expect(plus.width).toBeGreaterThanOrEqual(44);
    await expect(page.locator('.rep-fiche')).toBeHidden();   // elle est derrière « ⋯ »
    // La suite se fait défiler du doigt, sans élargir la page.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // Le pied de page est une rangée, pas une deuxième page.
    expect((await boite(page.locator('.site-footer'))).height).toBeLessThan(330);
});

test('contraste élevé et mode liseuse : plus d’image sous le texte', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await reprises(page, ['Premier']);
    const fond = () => page.locator('.rep-une .rep-texte').evaluate((l) => { const s = getComputedStyle(l); return [s.backgroundImage, s.backgroundColor, s.color]; });
    const regler = (p) => page.addInitScript((q) => localStorage.setItem('mh_prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('mh_prefs') || '{}'), ...q })), p);
    await regler({ theme: 'contrast' });
    await page.goto('/accueil.html');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'contrast');
    await expect.poll(fond).toEqual(['none', 'rgb(0, 0, 0)', 'rgb(255, 255, 255)']);
    await regler({ encre: 'oui' });
    await page.goto('/accueil.html');
    await expect.poll(fond).toEqual(['none', 'rgb(255, 255, 255)', 'rgb(0, 0, 0)']);
});

test('« Retirer de Reprendre » s’annule, à la date d’origine', async ({ page }) => {
    const progres = await reprises(page, ['Premier', 'Second']);
    const envois = [];
    await page.route(/\/me\/progress\/ab1$/, (r) => {
        const m = r.request().method();
        envois.push([m, m === 'PUT' ? r.request().postDataJSON() : null]);
        if (m === 'DELETE') { envois.avant = progres.ab1; delete progres.ab1; } else progres.ab1 = envois.avant;
        return r.fulfill({ json: { ok: true } });
    });
    await page.goto('/accueil.html');
    await page.locator('.rep-ligne').hover();
    await page.getByRole('button', { name: 'Autres actions pour « Second »' }).click();
    await page.getByRole('menuitem', { name: 'Retirer de « Reprendre »' }).click();
    await expect(page.locator('.rep-ligne')).toHaveCount(0);
    await page.locator('.undo-bar-action').click();
    await expect(page.locator('.rep-ligne')).toHaveCount(1);
    expect(envois.map(([m]) => m)).toEqual(['DELETE', 'PUT']);
    expect(envois[1][1]).toMatchObject({ chapterId: 'c1', chapter: '2', page: 4, totalPages: 20, source: 'mangadex', clientAt: progres.ab1.updatedAt });
});

test('rien de nouveau : une phrase et son geste, pas un rayon vide', async ({ page }) => {
    await reprises(page, ['Premier']);
    await page.goto('/accueil.html');
    const rayon = page.locator('#shelfNew');
    await expect(rayon).toHaveClass(/shelf--rien/);
    expect((await boite(rayon)).height).toBeLessThan(40);
    await expect(rayon.getByRole('button', { name: 'Vérifier maintenant' })).toBeVisible();
});
