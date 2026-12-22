// Retirer sa note depuis la fiche, avec le vrai serveur et la vraie base.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

test.use({ serviceWorkers: 'block' });

test('noter, retirer, annuler : le serveur suit, et le bouton se montre au bon moment', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/sources\/[^/]+\/mangas\/note-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'note-e2e', title: 'Série notée', description: '', genres: [], authors: [], cover: '' } }));
    await page.route(/\/mangas\/note-e2e\/chapters/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
    await page.goto('/serie.html?id=note-e2e&source=mangadex');
    // Une exécution coupée avant la fin aurait laissé une note.
    await page.evaluate(() => window.API.ready.then(() => window.API.ratings.remove('note-e2e')).catch(() => {}));
    await page.reload();
    const bouton = page.locator('#btnRetirerNote');
    await expect(page.locator('#btnSaveReview')).toBeVisible();
    await expect(bouton).toBeHidden();
    await page.locator('.rate-hit[data-v="8"]').click();
    await expect(bouton).toBeVisible();
    await bouton.click();
    await expect(bouton).toBeHidden();
    const maNote = () => page.evaluate(async () => (await window.API.ratings.get('note-e2e')).mine?.rating ?? null);
    expect(await maNote()).toBe(null);
    await page.locator('.undo-bar button').first().click();
    await expect(page.locator('#rateHint')).toContainText('4,0/5');
    expect(await maNote()).toBe(8);
    await page.evaluate(() => window.API.ratings.remove('note-e2e'));
});
