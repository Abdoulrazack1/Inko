// PLT-13 : le raccourci « Prêter » de l'icône pose le mode invité. Les
// réglages ne partent pas au serveur : rien n'est écrit dans la base de test.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('accueil.html?invite=1 active le mode invité et nettoie l’adresse', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/me\/settings$/, (r) => (r.request().method() === 'PUT' ? r.fulfill({ json: { ok: true } }) : r.continue()));
    await page.goto('/accueil.html?invite=1');
    await expect(page).toHaveURL(/\/accueil\.html$/);
    await expect(page.locator('#mhBandeauInvite')).toContainText('Mode invité');
    await expect(page.locator('html')).toHaveClass(/mode-invite/);
    // Un rechargement le garde : il vit dans les réglages, pas dans l'adresse.
    await page.reload();
    await expect(page.locator('#mhBandeauInvite')).toBeVisible();
    await page.locator('#mhInviteFin').click();
    await expect(page.locator('#mhBandeauInvite')).toHaveCount(0);
});
