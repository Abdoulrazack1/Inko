'use strict';
// « Parce que tu lis… » affichait des couvertures pour adultes alors que le
// réglage les refuse : ces suggestions viennent d'AniList, pas d'une source.
const { test, expect } = require('@playwright/test');
const { ouvrir } = require('../helpers/e2e');

test.use({ serviceWorkers: 'block' });

test('une suggestion pour adultes n’apparaît que si le réglage l’autorise', async ({ page }) => {
    await page.route(/\/api\/.*\/mangas\/m-sugg\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'c1', chapter: '1' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-sugg(\?|$)/, (r) => r.fulfill({ json: { id: 'm-sugg', title: 'Suggestions', tags: [] } }));
    await page.route('**/api/anilist/similar**', (r) => r.fulfill({ json: { items: [
        { id: 1, title: 'Pour adultes', contentRating: 'adult' }, { id: 2, title: 'Tout public', contentRating: null }] } }));
    const noms = page.locator('#similarRow .sim-nom');
    await ouvrir(page, '/serie.html?id=m-sugg&src=mangadex');
    await expect(noms).toHaveText(['Tout public']);
    await page.evaluate(() => window.MH.setNsfwAllowed(true));
    await page.reload();
    await expect(noms).toHaveText(['Pour adultes', 'Tout public']);
});
