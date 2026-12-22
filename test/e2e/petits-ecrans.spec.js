// UXD-06 : avec le texte de 16 px, aucune page ne déborde, même sur 320 px.
const { test, expect } = require('@playwright/test');
const { toutesRubriques } = require('../helpers/e2e');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const PAGES = ['accueil', 'catalogue', 'bibliotheque', 'serie?id=ref-0&source=weebcentral', 'profil', 'stats', 'notes', 'parametres', 'notifications', 'recherche?q=lune', 'sources', 'downloads'];
for (const adresse of PAGES) {
    test(`320 px : ${adresse}`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await figer(page, 'light');
        const [nom, suite] = adresse.split('?');
        await page.goto(`/${nom}.html${suite ? '?' + suite : ''}`, { waitUntil: 'load' });
        await page.locator('#inkoMobileNav').waitFor();
        await toutesRubriques(page);
        await page.waitForLoadState('networkidle').catch(() => {});
        expect(await page.evaluate(() => getComputedStyle(document.body).fontSize)).toBe('16px');
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
        if (process.env.ZZ) await page.screenshot({ path: `/tmp/revue/${nom}.png` });
    });
}
