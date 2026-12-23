// La référence de l'API : trouver une route, la lire, l'essayer sur place.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

test.beforeEach(async ({ page }) => { await passerPremierLancement(page, { consentement: true }); });

test('les sujets mènent aux routes, et l’adresse les retrouve', async ({ page }) => {
    await page.goto('/reference-api.html');
    await expect(page.locator('.ra-sujets li')).toHaveCount(20);
    await expect(page.locator('#raCompte')).toHaveText(/^\d{3} routes$/);
    await expect(page.locator('#raExemple')).toContainText('Authorization: Bearer $JETON');

    await page.locator('.ra-sujets a', { hasText: 'Listes' }).click();
    await expect(page).toHaveURL(/#listes$/);
    await expect(page.locator('.ra-famille h2')).toHaveText('Listes');
    await expect(page.locator('#raDebut')).toBeHidden();
    await expect(page.locator('#raSommaire [aria-current="page"]')).toContainText('Listes');

    // Une route précise s'ouvre depuis son adresse.
    await page.goto('about:blank');
    await page.goto('/reference-api.html#post--me-favorites');
    const op = page.locator('#post--me-favorites');
    await expect(op).toHaveAttribute('open', '');
    await expect(op.locator('.ra-champs li').first()).toContainText('mangaId');
    await expect(op.locator('.ra-appel code')).toContainText('-X POST');
    await expect(op.locator('[data-essayer]')).toHaveCount(0);

    // Retour : la page revient aux sujets.
    await page.locator('.ra-tous').click();
    await expect(page.locator('.ra-sujets li')).toHaveCount(20);
});

test('on cherche en français, on filtre par accès, on essaie une lecture', async ({ page }) => {
    await page.goto('/reference-api.html');
    await expect(page.locator('.ra-sujets li')).toHaveCount(20);
    await page.locator('#raQ').fill('compteurs tableau de bord');
    await expect(page.locator('.ra-op')).toHaveCount(1);
    await expect(page.locator('.ra-chemin')).toHaveText('/me/domotique');

    await page.locator('#raQ').fill('health');
    const op = page.locator('#get--health');
    await op.locator('summary').click();
    await op.getByRole('button', { name: 'Essayer ici' }).click();
    await expect(op.locator('.ra-essai .ra-ok')).toHaveText('200');
    await expect(op.locator('.ra-essai pre')).toContainText('"ok"');

    // Aucun résultat : on propose de tout revoir.
    await page.locator('#raQ').fill('zzzz');
    await expect(page.getByText('Aucune route')).toBeVisible();
    await page.getByRole('button', { name: 'Tout revoir' }).click();
    await expect(page.locator('#raQ')).toHaveValue('');

    await page.locator('[data-acces="admin"]').click();
    await expect(page.locator('#raCompte')).toHaveText(/^\d+ sur \d{3} routes$/);
    await page.locator('.ra-sujets a').first().click();
    await expect(page.locator('.ra-op').first()).toBeVisible();
    const acces = await page.locator('.ra-op .ra-acces').allTextContents();
    expect(new Set(acces).size).toBe(1);
});

test('en anglais, les phrases des routes sont en anglais', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('inko_lang', 'en'));
    await page.goto('/reference-api.html#listes');
    await expect(page.locator('.ra-famille h2')).toHaveText('Lists');
    await expect(page.locator('#get--me-lists b')).toHaveText('Your lists');
    await page.locator('#post--me-lists summary').click();
    await expect(page.locator('#post--me-lists .ra-champs')).toContainText('text, up to');
});
