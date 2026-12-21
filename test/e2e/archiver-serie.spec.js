// BIB-20 : archiver une série au lieu de la retirer. Elle quitte la
// bibliothèque, se retrouve dans « Séries archivées », et revient d'un geste.
// Les deux séries de test sont retirées à la fin.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });

test('archiver, retrouver dans les archives, rendre', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/bibliotheque.html');
    await page.evaluate(async () => {
        await window.API.me.addFavorite('arch-e2e-1', { source: 'mangadex', title: 'Série à archiver' });
        await window.API.me.addFavorite('arch-e2e-2', { source: 'mangadex', title: 'Série gardée' });
    });
    try {
        await page.reload();
        const carte = page.locator('[data-manga-id="arch-e2e-1"]');
        await expect(carte).toBeVisible();
        await expect(page.locator('#btnLibArchives')).toBeHidden();

        await carte.click({ button: 'right' });
        await page.locator('.mh-menu-carte').getByRole('menuitem', { name: 'Archiver' }).click();
        await expect(carte).toHaveCount(0);
        await expect(page.locator('[data-manga-id="arch-e2e-2"]')).toBeVisible();
        const fav = await page.evaluate(async () => (await window.API.me.favorites()).find(f => f.mangaId === 'arch-e2e-1'));
        expect(fav.archivedAt).toBeTruthy();

        // Les archives : la série seule, et le résumé des filtres le dit.
        await page.locator('#btnLibMore').click();
        await expect(page.locator('#libArchivesTxt')).toHaveText('Séries archivées (1)');
        await page.locator('#btnLibArchives').click();
        await expect(carte).toBeVisible();
        await expect(page.locator('[data-manga-id="arch-e2e-2"]')).toHaveCount(0);
        await expect(page.locator('#libFilterSummary')).toContainText('Archivées');

        // La rendre : elle quitte les archives, et revient dans la bibliothèque.
        await carte.click({ button: 'right' });
        await page.locator('.mh-menu-carte').getByRole('menuitem', { name: 'Rendre à la bibliothèque' }).click();
        await expect(carte).toHaveCount(0);
        await page.locator('#btnLibMore').click();
        await page.locator('#btnLibArchives').click();
        await expect(carte).toBeVisible();
        await expect(page.locator('[data-manga-id="arch-e2e-2"]')).toBeVisible();
    } finally {
        await page.evaluate(async () => {
            await window.API.me.removeFavorite('arch-e2e-1').catch(() => {});
            await window.API.me.removeFavorite('arch-e2e-2').catch(() => {});
        });
    }
});
