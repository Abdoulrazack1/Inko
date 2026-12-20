// HUB-09 : un plantage de la page survit au rechargement, et le diagnostic
// le montre. Les plantages du hub sont simulés : rien n'est écrit.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('le plantage d’une page se retrouve dans le diagnostic, puis s’efface', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    let efface = false;
    await page.route(/\/instance\/plantages$/, (r) => {
        if (r.request().method() === 'DELETE') { efface = true; return r.fulfill({ json: { ok: true } }); }
        return r.fulfill({ json: { plantages: [] } });
    });
    await page.goto('/accueil.html');
    await page.waitForLoadState('load');
    await page.evaluate(() => { setTimeout(() => { throw new Error('plantage de démonstration'); }, 0); });
    await expect.poll(() => page.evaluate(() => (window.MH.plantages() || []).length)).toBe(1);

    await page.goto('/parametres.html');
    await page.locator('#btnDiagVoir').click();
    const sortie = page.locator('#diagSortie');
    await expect(sortie).toContainText('plantage(s) gardé(s) sur cet appareil');
    await expect(sortie).toContainText('accueil.html · erreur : plantage de démonstration');

    await page.locator('#btnPlantagesEffacer').click();
    await expect(sortie).toContainText('0 plantage(s) gardé(s) sur cet appareil');
    expect(await page.evaluate(() => localStorage.getItem('inko_plantages'))).toBeNull();
    // L'administrateur efface aussi ceux du hub ; un autre compte, non.
    const admin = await page.evaluate(() => window.API?.user?.role === 'admin');
    expect(efface).toBe(admin);
});
