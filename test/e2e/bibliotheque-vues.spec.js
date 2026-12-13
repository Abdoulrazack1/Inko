// BIB-04, BIB-05, BIB-13 : vue enregistrée, index A→Z et clic droit, au téléphone et au PC.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

for (const [nom, width, height] of [['téléphone', 390, 844], ['bureau', 1280, 800]]) test('retrouver vite une série : ' + nom, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await passerPremierLancement(page, { consentement: true });
    const favs = Array.from({ length: 130 }, (_, i) => ({ mangaId: 'v' + i, title: String.fromCharCode(65 + Math.floor(i / 5)) + 'itre ' + i, source: 'mangadex', status: 'reading', cover: '' }));
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: favs }));
    await page.goto('/bibliotheque.html?tri=title');
    await expect(page.locator('#libIndex')).toBeVisible();
    await page.locator('#btnLibMore').click();
    await page.locator('#btnLibVue').click();
    await page.locator('.mh-modal input').fill('Par titre');
    await page.locator('.mh-modal [data-act="ok"]').click();
    await expect(page.locator('#libVues [data-vue]')).toHaveText('Par titre');
    for (const [lettre, id] of [['Y', 'v120'], ['C', 'v10']]) {
        await page.locator(`#libIndex [data-lettre="${lettre}"]`).click();
        await expect(page.locator(`[data-manga-id="${id}"]`)).toBeInViewport({ ratio: 0.9 });
    }
    if (width > 1000) {
        await page.locator('[data-manga-id="v10"]').click({ button: 'right' });
        await expect(page.locator('.mh-menu-carte')).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.evaluate(() => window.API.me.saveSettings({ lib_vues: '[]' }));
});
