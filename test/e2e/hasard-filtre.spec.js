// BIB-12 : « Au hasard » tire dans la vue affichée, pas dans toute la bibliothèque.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('le tirage au hasard respecte la recherche et les filtres', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const favs = Array.from({ length: 12 }, (_, i) => ({
        mangaId: 'h' + i, title: (i < 2 ? 'Dragon ' : 'Autre ') + i, source: 'mangadex',
        status: 'reading', cover: '',
    }));
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: favs }));
    // La page de la série n'a pas besoin d'exister : seule l'adresse compte.
    await page.route(/\/serie\.html/, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>serie</title>' }));
    await page.goto('/bibliotheque.html');
    await expect(page.locator('[data-manga-id="h11"]')).toBeVisible();

    await page.locator('#btnLibMore').click();
    await expect(page.locator('#libRandomTxt')).toHaveText('Ouvrir une série au hasard');
    await page.keyboard.press('Escape');

    await page.locator('#libSearch').fill('dragon');
    await expect(page.locator('[data-manga-id]')).toHaveCount(2);
    await page.locator('#btnLibMore').click();
    await expect(page.locator('#libRandomTxt')).toHaveText('Au hasard dans ce filtre (2)');
    await page.locator('#btnLibRandom').click();
    await page.waitForURL(/serie\.html/);
    expect(['h0', 'h1']).toContain(new URL(page.url()).searchParams.get('id'));
});
