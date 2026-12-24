// Au téléphone, trois rangées avant les couvertures : chercher et filtrer,
// les sources, puis le compte et le tri.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR', viewport: { width: 390, height: 844 } });

test('champ et filtres sur une rangée, couvertures dans le premier quart de l’écran', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/catalogue.html', { waitUntil: 'load' });
    const carte = page.locator('#resultsGrid .manga-card').first();
    await expect(carte).toBeVisible();
    const boite = async (s) => /** @type {any} */ (await page.locator(s).boundingBox());
    const champ = await boite('#catSearch'), filtres = await boite('#btnFiltresFeuille');
    expect(Math.abs(champ.y - filtres.y)).toBeLessThan(4);
    expect(filtres.width).toBeGreaterThanOrEqual(44);
    const compte = await boite('#resultsCount'), tri = await boite('#sortSelect');
    expect(tri.y).toBeLessThan(compte.y + compte.height);
    // Les cartes arrivent en glissant de quelques pixels : on attend qu'elles soient posées.
    await expect.poll(async () => /** @type {any} */ (await carte.boundingBox()).y).toBeLessThan(240);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('le bouton des filtres garde son nom et dit combien sont posés', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/catalogue.html', { waitUntil: 'load' });
    const bouton = page.getByRole('button', { name: 'Filtres', exact: true });
    await expect(page.locator('#catFiltresN')).toBeHidden();
    await bouton.click();
    const feuille = page.getByRole('dialog', { name: 'Filtres' });
    await feuille.getByRole('button', { name: 'Drame' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('#catFiltresN')).toHaveText('1');
});
