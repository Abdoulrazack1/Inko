// DL-09 : la valise de voyage propose un plan, puis remplit la file.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('valise de voyage : choisir une taille, voir le plan, tout télécharger', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/me\/settings$/, (r) => r.request().method() === 'PUT' ? r.fulfill({ json: { ok: true } }) : r.continue());
    await page.route(/\/me\/progress(\?|$)/, (r) => r.fulfill({ json: {
        enc: { chapter: '2', source: 'mangadex', updatedAt: '2026-12-19T10:00:00Z' },
    } }));
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.request().method() === 'GET' ? r.fulfill({ json: [
        { mangaId: 'enc', source: 'mangadex', title: 'Série en cours', status: 'reading' },
        { mangaId: 'prev', source: 'mangadex', title: 'Série prévue', status: 'planned' },
    ] }) : r.continue());
    const chapitres = (pre, n) => ({ results: Array.from({ length: n }, (_, i) => ({ id: pre + (i + 1), chapter: String(i + 1), lang: 'fr' })), total: n });
    await page.route(/\/mangas\/enc\/chapters/, (r) => r.fulfill({ json: chapitres('enc', 400) }));
    await page.route(/\/mangas\/prev\/chapters/, (r) => r.fulfill({ json: chapitres('prev', 400) }));
    // Les pages ne répondent jamais : la file garde ce qu'on lui confie.
    await page.route(/\/chapters\/[a-z]+\d+\/pages|\/chapter\/[a-z]+\d+/, () => {});

    // La session s'ouvre après l'appui, comme au premier lancement.
    await page.route(/\/auth\/local/, async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
    await page.goto('/downloads.html');
    await page.locator('#dlValise').click();
    const feuille = page.locator('.mh-feuille');
    await expect(feuille.locator('.valise-taille[aria-pressed="true"]')).toHaveText('2 Go');
    // Sans téléchargement mesuré, 6 Mo par chapitre : 500 Mo × 95 % → 79 chapitres.
    await feuille.locator('.valise-taille', { hasText: '500 Mo' }).click();
    await expect(page.locator('#valiseTotal')).toHaveText('79 chapitres, environ 474 Mo sur 500 Mo.');
    await expect(page.locator('#valiseListe .valise-titre')).toHaveText(['Série en cours', 'Série prévue']);
    await expect(page.locator('#valiseListe .valise-detail').first()).toContainText('chapitres 3 à');
    await expect(page.locator('.valise-note')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await page.locator('#valiseOk').click();
    await expect(page.locator('.mh-feuille')).toHaveCount(0);
    expect(await page.evaluate(() => window.DlFile.liste().length)).toBe(79);
    expect(await page.evaluate(() => window.Storage.getPref('valiseTaille'))).toBe(String(500 * 1048576));
});
