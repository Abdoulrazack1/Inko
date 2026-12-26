// INT-05 : relier une liseuse Kobo depuis Paramètres, suivre la ligne donnée
// comme le ferait la liseuse, puis la retirer. Le compte de test finit sans liseuse.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('relier une Kobo, la synchroniser, la retirer', async ({ page, request }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#appareils');
    const carte = page.locator('#cardKobo');
    await expect(carte).toBeVisible();
    await carte.getByRole('button', { name: 'Relier' }).click();
    await expect(page.locator('#koboFiche')).toBeFocused();
    const ligne = await page.locator('#koboLigne').textContent();
    expect(ligne).toMatch(/^api_endpoint=http:\/\/.+\/api\/kobo\/[0-9a-f]{48}$/);
    await expect(carte).toContainText('Pas encore synchronisée');

    // La liseuse : sans session, avec la seule adresse de la ligne.
    const racine = new URL(ligne.split('=')[1]).pathname;
    const r = await request.get(racine + '/v1/library/sync');
    expect(r.status()).toBe(200);
    expect(r.headers()['x-kobo-synctoken']).toBeTruthy();

    await page.reload();
    await expect(carte).toContainText('Dernière synchronisation');
    await expect(page.locator('#koboFiche')).toHaveCount(0);
    await carte.getByRole('button', { name: /^Retirer/ }).click();
    await page.locator('.mh-modal').getByRole('button', { name: 'Retirer' }).click();
    await expect(carte.getByRole('button', { name: /^Retirer/ })).toHaveCount(0);
    expect((await request.get(racine + '/v1/library/sync')).status()).toBe(401);
});
