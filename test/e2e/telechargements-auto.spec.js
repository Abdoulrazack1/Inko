// DL-01 à DL-03 : activer depuis la série, voir la file attendre, forcer, retrouver les réglages.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('téléchargement automatique d’une série, puis conditions', async ({ page }) => {
    test.setTimeout(90000);   // plusieurs pages chargées d’affilée
    await passerPremierLancement(page, { consentement: true });
    // Un téléphone sur le réseau mobile.
    await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { type: 'cellular', effectiveType: '4g', addEventListener() {} } }));
    const id = 'auto-e2e', image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    await page.route(/\/sources\/mangadex\/mangas\/auto-e2e(\?|$)/, (r) => r.fulfill({ json: { id, title: 'Série auto', tags: [], status: 'ongoing', cover: '' } }));
    await page.route(/\/mangas\/auto-e2e\/chapters/, (r) => r.fulfill({ json: { results: [4, 3, 2, 1].map((n) => ({ id: 'ch' + n, chapter: n, title: '', lang: 'fr', date: '2026-01-01' })), total: 4 } }));
    await page.route(/\/chapters\/ch\d\/pages|\/chapter\/ch\d/, (r) => r.fulfill({ json: { pages: ['/planche.png?' + r.request().url().match(/ch\d/)[0]] } }));
    await page.route(/planche\.png/, (r) => r.fulfill({ contentType: 'image/png', body: image }));
    await page.route(/\/artwork\?/, (r) => r.fulfill({ json: { banner: null, cover: null, title: null } }));
    await page.goto('/bibliotheque.html');
    await page.evaluate((i) => window.API.me.addFavorite(i, { source: 'mangadex', title: 'Série auto' }), id);
    await page.goto(`/serie.html?id=${id}&source=mangadex`);
    await page.locator('#btnFavorite').click();
    await page.locator('#btnDlAuto').click();
    await expect.poll(() => page.evaluate(() => window.DlFile.liste().length)).toBe(3);

    await page.goto('/downloads.html');
    await expect(page.locator('.dl-attente')).toHaveText('En attente du Wi-Fi');
    await page.locator('#dlRegles summary').click();
    await expect(page.locator('#dlAutoNote')).toHaveText('Série auto');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE, fullPage: true });
    await page.locator('#dlqForcer').click();
    await expect(page.locator('#dlBody .dl-chap')).toHaveCount(3, { timeout: 15000 });

    await page.locator('#dlPlageOn').check();
    await page.locator('#dlPlageDe').selectOption('23');
    await page.locator('#dlApresLecture').selectOption('3');
    await page.reload();
    expect(await page.evaluate(() => ({ c: window.MHDl.conditions(), n: window.MHDl.apresLecture() }))).toEqual({ c: { wifi: false, secteur: false, plage: '23-7' }, n: 3 });
    await page.evaluate((i) => window.API.me.removeFavorite(i), id);
});
