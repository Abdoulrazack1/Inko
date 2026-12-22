// INT-03 : créer un jeton d'API, le voir une fois, s'en servir, le révoquer.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test.afterEach(async ({ page }) => {
    // Rien ne reste sur le compte de test, même après un échec.
    await page.evaluate(async () => {
        for (const j of (await window.API.me.jetonsApi().catch(() => [])) || []) {
            if (j.nom === 'Essai e2e') await window.API.me.revoquerJetonApi(j.id).catch(() => {});
        }
    }).catch(() => {});
});

test('créer, utiliser en lecture seule, puis révoquer', async ({ page, request }) => {
    test.setTimeout(60000);
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#hub');
    const carte = page.locator('#cardJetonsApi');
    await expect(carte).toBeVisible();
    await carte.getByLabel('Nom').fill('Essai e2e');
    await carte.getByLabel('Échéance').selectOption('7');
    await carte.getByRole('button', { name: 'Créer le jeton' }).click();
    const valeur = carte.locator('#jetonValeur');
    await expect(valeur).toHaveText(/^inko_pat_/);
    const jeton = await valeur.innerText();
    const ligne = carte.locator('.jeton-ligne', { hasText: 'Essai e2e' });
    await expect(ligne).toContainText('Lecture seule · expire dans 7 jours · jamais servi');

    const auth = { Authorization: 'Bearer ' + jeton };
    expect((await request.get('/api/me/favorites', { headers: auth })).status()).toBe(200);
    expect((await request.put('/api/me/settings', { headers: auth, data: { x: 1 } })).status()).toBe(403);
    expect((await request.get('/api/me/api-tokens', { headers: auth })).status()).toBe(403);

    await ligne.getByRole('button', { name: 'Révoquer « Essai e2e »' }).click();
    await page.getByRole('button', { name: 'Révoquer', exact: true }).click();
    await expect(ligne).toHaveCount(0);
    expect((await request.get('/api/me/favorites', { headers: auth })).status()).toBe(401);
});
