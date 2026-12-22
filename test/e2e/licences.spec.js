// DOC-05 : les licences des composants se lisent dans l'application.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { generer } = require('../../scripts/build/gen-licences');

test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => { await passerPremierLancement(page, { consentement: true }); });

test('Paramètres › Licences des composants : le texte livré s’affiche et se replie', async ({ page }) => {
    await page.route('**/assets/licences.txt', (r) => r.fulfill({ contentType: 'text/plain; charset=utf-8', body: generer('web') }));
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/parametres.html#appareils');
    const bouton = page.locator('#btnLicences');
    await bouton.click();
    const zone = page.locator('#licencesSortie');
    await expect(zone).toContainText('SIL OPEN FONT LICENSE');
    await expect(bouton).toHaveAttribute('aria-expanded', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await zone.screenshot({ path: process.env.CAPTURE_LICENCES || test.info().outputPath('licences.png') });
    await bouton.click();
    await expect(zone).toBeHidden();
});

test('depuis les sources, sans fichier livré : un message, pas une erreur', async ({ page }) => {
    await page.route('**/assets/licences.txt', (r) => r.fulfill({ status: 404, body: '' }));
    await page.goto('/parametres.html#appareils');
    await page.locator('#btnLicences').click();
    await expect(page.getByText('NOTICE.md')).toBeVisible();
    await expect(page.locator('#licencesSortie')).toBeHidden();
});
