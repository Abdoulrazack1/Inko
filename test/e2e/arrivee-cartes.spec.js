// Les cartes arrivent en fondu, mais ne dépendent jamais de l'animation pour
// être visibles.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

for (const reduit of [false, true]) {
    test(`le catalogue ${reduit ? 'sans' : 'avec'} animation : cartes visibles, style intact`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: reduit ? 'reduce' : 'no-preference' });
        await figer(page, 'dark');
        await page.addInitScript(() => {
            const w = /** @type {any} */ (window); w.__animees = 0;
            const vrai = Element.prototype.animate;
            Element.prototype.animate = function (...a) { if (this.matches('.manga-card')) w.__animees++; return vrai.apply(this, /** @type {any} */ (a)); };
        });
        await page.goto('/catalogue.html', { waitUntil: 'networkidle' });
        const carte = page.locator('.manga-card').first();
        await expect(carte).toBeVisible();
        await expect.poll(() => carte.evaluate((c) => getComputedStyle(c).opacity)).toBe('1');
        expect(await carte.getAttribute('style')).toBeNull();
        const animees = await page.evaluate(() => /** @type {any} */ (window).__animees);
        if (reduit) expect(animees).toBe(0); else expect(animees).toBeGreaterThan(0);
        expect(await page.evaluate(() => 'gsap' in window)).toBe(false);
    });
}
