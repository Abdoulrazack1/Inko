// PLT-14 : sur une liseuse, le mode liseuse est proposé une fois. Les
// réglages ne partent pas au serveur : rien n'est écrit dans la base de test.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; U; Android 2.0; fr-fr;) AppleWebKit/538.1 (KHTML, like Gecko) Version/4.0 Mobile Safari/538.1 (Kobo Libra 2)' });

test('une Kobo se voit proposer le mode liseuse, une seule fois', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/me\/settings$/, (r) => (r.request().method() === 'PUT' ? r.fulfill({ json: { ok: true } }) : r.continue()));
    await page.goto('/accueil.html');
    const barre = page.locator('.liseuse-propose');
    await expect(barre).toContainText('Écran de liseuse reconnu');
    await expect(page.locator('html')).not.toHaveAttribute('data-encre', '');
    await barre.getByRole('button', { name: 'Activer' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-encre', '');
    await expect(page.locator('link#feuilleEncre')).toHaveCount(1);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-encre', '');
    await expect(page.locator('.liseuse-propose')).toHaveCount(0);
});

test('fermée sans répondre, la proposition ne revient pas', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/me\/settings$/, (r) => (r.request().method() === 'PUT' ? r.fulfill({ json: { ok: true } }) : r.continue()));
    await page.goto('/accueil.html');
    await page.locator('.liseuse-propose [aria-label="Non merci"]').click();
    await page.reload();
    await page.waitForLoadState('load');
    await expect(page.locator('.liseuse-propose')).toHaveCount(0);
    await expect(page.locator('html')).not.toHaveAttribute('data-encre', '');
});
