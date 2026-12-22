// UXD-09 : le haut de la fiche prend la teinte de la couverture, le texte reste lisible.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

for (const theme of ['light', 'dark']) test(`deux couvertures, deux teintes (${theme})`, async ({ page }) => {
    await figer(page, theme);
    const teintes = [];
    for (const n of [0, 1]) {
        // Les données figées rendent toujours la même série : c'est sa couverture qui change.
        if (n) await page.route(/\/api\/img\?|\.invalid\//, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#2f5bb0"/></svg>' }));
        await page.goto(`/serie.html?id=ref-0&source=weebcentral`, { waitUntil: 'load' });
        const hero = page.locator('#serieHero');
        await expect(hero).toHaveClass(/teintee/);
        teintes.push(await hero.evaluate((e) => +getComputedStyle(e).getPropertyValue('--teinte-h')));
        // Le fond teinté, au plus fort, contre l'encre secondaire de la fiche.
        const ratio = await hero.evaluate((e) => {
            const cv = document.createElement('canvas'); cv.width = cv.height = 1;
            const ctx = /** @type {any} */ (cv.getContext('2d'));
            const lum = (c) => {
                ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1);
                const [r, v, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
                return 0.2126 * r + 0.7152 * v + 0.0722 * b;
            };
            const s = getComputedStyle(e);
            const fond = lum(`oklch(${s.getPropertyValue('--teinte-l').trim() || '.88'} ${+s.getPropertyValue('--teinte-c') * 0.5} ${s.getPropertyValue('--teinte-h')})`);
            const encre = lum(getComputedStyle(/** @type {Element} */ (document.querySelector('.serie-meta-row'))).color);
            return (Math.max(fond, encre) + 0.05) / (Math.min(fond, encre) + 0.05);
        });
        expect(ratio, `série ${n}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(Math.abs(teintes[0] - teintes[1])).toBeGreaterThan(40);
});

test('contraste élevé : le fond reste uni', async ({ page }) => {
    await figer(page, 'contrast');
    await page.goto('/serie.html?id=ref-0&source=weebcentral', { waitUntil: 'load' });
    await expect(page.locator('#serieHero')).toHaveClass(/teintee/);
    expect(await page.locator('#serieHero').evaluate((e) => getComputedStyle(e, '::before').opacity)).toBe('0');
});

test('accueil : sur PC, le bandeau « Reprendre » prend la teinte de sa couverture', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const theme of ['dark', 'light']) {
        await figer(page, theme);
        await page.goto('/accueil.html', { waitUntil: 'load' });
        const latte = page.locator('.latte--ouverte');
        await expect(latte).toHaveClass(/teintee/);
        expect(await latte.evaluate((l) => getComputedStyle(l).backgroundImage), theme).toContain('oklch');
    }
});
