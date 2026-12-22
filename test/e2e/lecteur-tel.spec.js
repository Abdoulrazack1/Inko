// UXD-36 : le lecteur de mangas au téléphone — où l'on est, le signet, les réglages ; le reste dans « ⋯ ».
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true });

const ouvrir = async (page, n = 1) => {
    await figer(page, 'dark');
    await page.goto(`/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=${n}`, { waitUntil: 'load' });
    await expect(page.locator('.reader-page-img').first()).toBeVisible();
};

test('la barre tient en quatre commandes de 44 px, et mène à la liste des chapitres', async ({ page }) => {
    await ouvrir(page);
    const vus = await page.locator('.reader-toolbar :is(a, button, select):visible').evaluateAll((es) => es.map((e) => { const r = e.getBoundingClientRect(); return [e.id || e.className, Math.round(r.height)]; }));
    expect(vus.map((v) => v[0])).toEqual(['toolbar-back', 'btnChapTiroir', 'btnBookmark', 'btnReaderSettings', 'btnReaderMore']);
    for (const [nom, h] of vus) expect(h, String(nom)).toBeGreaterThanOrEqual(44);
    await expect(page.locator('#btnChapTiroir')).toContainText('Le Passeur de lune');
    await expect(page.locator('.reader-modebar')).toBeHidden();
    await page.locator('#btnChapTiroir').tap();
    await expect(page.locator('.reader-tiroir-item').first()).toBeVisible();
});

test('les modes sont dans les réglages, notes et téléchargement dans « ⋯ »', async ({ page }) => {
    await ouvrir(page);
    await page.locator('#btnReaderSettings').tap();
    await page.locator('#readerSettings [data-key="mode"] [data-val="scroll"]').tap();
    await expect(page.locator('.reader-scroll-wrapper')).toBeVisible();
    await page.locator('#rsClose').tap();
    await page.locator('#btnReaderMore').tap();
    await expect(page.locator('[data-presse="btnDownload"]')).toBeVisible();
    await page.locator('[data-presse="btnNotes"]').tap();
    await expect(page.locator('.notes-panel')).toBeVisible();
});

test('le curseur se remplit depuis la première page, dans le sens de lecture', async ({ page }) => {
    await ouvrir(page);
    const p = () => page.locator('#pageScrub').evaluate((e) => [getComputedStyle(e).getPropertyValue('--p').trim(), getComputedStyle(e).getPropertyValue('--sens').trim()]);
    expect(await p()).toEqual(['0%', 'to left']);
    await page.locator('.reader-nav-btn[aria-label="Page suivante"]').tap();
    await expect.poll(async () => parseFloat((await p())[0])).toBeGreaterThan(30);
});
