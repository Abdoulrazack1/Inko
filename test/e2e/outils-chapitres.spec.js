// Les outils de la liste des chapitres tiennent sur une rangée ; le reste est
// dans « ⋯ », qui ne passe pas sous la barre du bas du téléphone.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

for (const [nom, options] of [
    ['PC', { viewport: { width: 1300, height: 900 } }],
    ['téléphone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
]) {
    test.describe(nom, () => {
        test.use({ serviceWorkers: 'block', locale: 'fr-FR', ...options });

        test('une rangée d’outils, un menu entier et au clavier', async ({ page }) => {
            await figer(page, 'light');
            await page.goto('/serie.html?id=ref-0&source=weebcentral');
            await page.locator('[data-tab="chapitres"]').click();
            const outils = page.locator('.chapters-controls > *:visible');
            await expect(outils).toHaveCount(4);
            // UXD-59 : au téléphone, la recherche a sa rangée et son invite s'y lit en entier.
            const recherche = page.locator('#chapSearch');
            if (nom === 'téléphone') {
                expect(await recherche.evaluate((el) => { const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(el).font; return c.measureText(el.placeholder).width < el.clientWidth - 24; })).toBe(true);
            }
            const rang = nom === 'téléphone' ? page.locator('.chapters-block-title, .chapters-controls > *:visible:not(#chapSearch)') : outils;
            const boites = await Promise.all((await rang.all()).map((o) => o.boundingBox()));
            const milieux = boites.map((b) => Math.round(b.y + b.height / 2));
            expect(Math.max(...milieux) - Math.min(...milieux)).toBeLessThanOrEqual(1);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

            const plus = page.locator('#chapPlus');
            await plus.click();
            await expect(plus).toHaveAttribute('aria-expanded', 'true');
            const entrees = page.locator('#chapPlusMenu [role="menuitem"]');
            await expect(entrees).toHaveCount(4);
            await expect(entrees.first()).toBeFocused();
            for (const e of await entrees.all()) {
                expect(await e.evaluate((el) => { const b = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)); }), 'rien ne le couvre').toBe(true);
            }
            await page.keyboard.press('Escape');
            await expect(page.locator('#chapPlusMenu')).toBeHidden();
            await expect(plus).toBeFocused();
            // Un clic à côté le referme aussi.
            await plus.click();
            await page.locator('.chapters-block-title').click();
            await expect(page.locator('#chapPlusMenu')).toBeHidden();
        });
    });
}
