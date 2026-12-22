// UXD-41 : dans les filtres du catalogue, dix genres d'abord ; ceux qui filtrent restent visibles.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

test('dix genres, tous à la demande, et le reste des filtres sans défiler', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await figer(page, 'light');
    await page.goto('/catalogue.html', { waitUntil: 'load' });
    const vus = page.locator('#filterGenres .filter-tag:visible'), plus = page.locator('#filterGenres .filter-plus');
    await expect(vus).toHaveCount(10);
    expect((await page.locator('#filterYear').boundingBox()).y).toBeLessThan(900);
    // Un genre choisi au fond de la liste se voit encore, une fois repliée.
    await plus.click();
    await expect(plus).toHaveAttribute('aria-expanded', 'true');
    const total = await vus.count();
    expect(total).toBeGreaterThan(13);
    const dernier = await vus.last().getAttribute('data-tag');
    await vus.last().click();
    await plus.click();
    await expect(vus).toHaveCount(11);
    await expect(page.locator(`#filterGenres [data-tag="${dernier}"]`)).toBeVisible();
    // Chercher regarde dans toute la liste, puis rend la liste courte.
    await page.locator('#filterGenreSearch').fill(dernier.slice(0, 4));
    await expect(plus).toBeHidden();
    await expect(page.locator(`#filterGenres [data-tag="${dernier}"]`)).toBeVisible();
    await page.locator('#filterGenreSearch').fill('');
    await expect(vus).toHaveCount(11);
    // Champ et « Lecture aléatoire » sur une rangée.
    const milieu = async (s) => { const b = await page.locator(s).boundingBox(); return b.y + b.height / 2; };
    expect(Math.abs(await milieu('#catSearch') - await milieu('#btnRandom'))).toBeLessThan(6);
});

test('au téléphone, « Effacer » vide vraiment les filtres', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await figer(page, 'light');
    await page.goto('/catalogue.html', { waitUntil: 'load' });
    await page.locator('#btnFiltresFeuille').click();
    const feuille = page.locator('.mh-feuille');
    await expect(feuille.locator('.filters-header')).toBeHidden();   // un seul titre, celui de la feuille
    await feuille.locator('#filterGenres .filter-tag').first().click();
    await expect(feuille.locator('.filter-tag.active')).toHaveCount(1);
    await feuille.getByRole('button', { name: 'Effacer' }).click();
    await expect(feuille.locator('.filter-tag.active')).toHaveCount(0);
});
