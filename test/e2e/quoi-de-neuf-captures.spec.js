// HUB-03 : les captures du « Quoi de neuf » s'affichent, sans faire sauter la page ni déborder.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('quoi de neuf : captures chargées, légendées, à la largeur de l’écran', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/versions.html');
    const figures = page.locator('.ve-capture');
    await expect(figures.first()).toBeAttached();
    expect(await figures.count()).toBeGreaterThanOrEqual(2);
    for (const f of await figures.all()) {
        await f.scrollIntoViewIfNeeded();
        const img = f.locator('img');
        await expect.poll(() => img.evaluate((i) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
        expect(await img.getAttribute('alt')).toBe(await f.locator('figcaption').textContent());
        // Réservée avant chargement (largeur et hauteur posées), puis à l'échelle.
        const r = await img.evaluate((i) => ({ l: i.getBoundingClientRect().width, h: i.getBoundingClientRect().height, rapport: i.naturalHeight / i.naturalWidth }));
        expect(r.l).toBeLessThanOrEqual(390);
        expect(Math.abs(r.h / r.l - r.rapport)).toBeLessThan(0.02);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
