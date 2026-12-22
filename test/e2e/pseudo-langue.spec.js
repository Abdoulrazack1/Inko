// UXD-30 : la pseudo-langue allonge les textes de l'interface de 40 %.
// Elle doit tenir dans un téléphone étroit sans défilement de côté.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement, toutesRubriques } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 360, height: 740 } });

const PAGES = ['/aide.html', '/parametres.html', '/sources.html', '/catalogue.html'];

for (const chemin of PAGES) {
    test(`${chemin} en pseudo-langue : textes allongés, rien ne déborde`, async ({ page }) => {
        await passerPremierLancement(page, { consentement: true });
        await page.goto(chemin + '?langue=pseudo');
        await toutesRubriques(page);
        await expect.poll(() => page.evaluate(() => document.body.innerText.split('⟦').length - 1)).toBeGreaterThan(3);
        expect(await page.evaluate(() => document.documentElement.lang)).toBe('fr-XA');
        const deborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(deborde).toBeLessThanOrEqual(1);
    });
}

test('le retour au français rend les textes d’origine', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/aide.html?langue=pseudo');
    await expect.poll(() => page.evaluate(() => document.body.innerText.includes('⟦'))).toBe(true);
    await page.evaluate(() => window.MH.loadI18n('fr'));
    expect(await page.evaluate(() => document.body.innerText.includes('⟦'))).toBe(false);
});
