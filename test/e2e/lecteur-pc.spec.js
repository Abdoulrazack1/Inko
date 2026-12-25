// UXD-42 : sur PC, le lecteur de mangas n'a qu'une barre, et rien ne s'y chevauche.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

for (const width of [1100, 1280, 1440, 1920]) test(`à ${width} px`, async ({ page }) => {
    await figer(page, 'dark');
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/chapitre.html?manga=ref-0&chapter=c2&source=weebcentral&page=2', { waitUntil: 'load' });
    await expect(page.locator('.reader-page-img').first()).toBeVisible();
    // Le pire cas : un titre très long.
    await page.locator('.toolbar-back-titre').evaluate((e) => { e.textContent = 'The Extraordinary Long Title of a Reincarnated Swordsman Who Only Wants to Read in Peace'; });
    const boites = await page.locator('#readerToolbar :is(.toolbar-back, .toolbar-source, button, select), #readerModebar > *').filter({ visible: true })
        .evaluateAll((es) => es.map((e) => { const r = e.getBoundingClientRect(); return { n: e.id || e.textContent.trim().slice(0, 12), g: r.left, d: r.right, h: r.top, b: r.bottom }; }).sort((a, b) => a.g - b.g));
    expect(boites.length).toBeGreaterThan(12);
    for (const [i, x] of boites.entries()) {
        expect(x.b, x.n).toBeLessThanOrEqual(50);
        if (i) expect(x.g, `${boites[i - 1].n} / ${x.n}`).toBeGreaterThanOrEqual(boites[i - 1].d - 1);
    }
    expect(boites.at(-1).d).toBeLessThanOrEqual(width);
    // La planche entière et son numéro tiennent à l'écran ; les vignettes commencent dessous.
    const planche = await page.locator('.reader-page-img').first().boundingBox();
    expect(planche.height).toBeGreaterThan(780);
    expect(planche.y + planche.height).toBeLessThan(880);
    expect((await page.locator('.reader-thumb').first().boundingBox()).y).toBeGreaterThanOrEqual(896);
    await page.locator('#readerModebar [data-mode="scroll"]').click();
    await expect(page.locator('.reader-scroll-wrapper')).toBeVisible();
    // En défilant, les modes restent dans la barre.
    await page.evaluate(() => window.scrollTo(0, 1200));
    await expect.poll(async () => (await page.locator('#readerModebar [data-mode="page"]').boundingBox()).y).toBeLessThan(20);
});

test('application Windows : rien de vide entre la barre de titre et la planche', async ({ page }) => {
    const haut = async () => (await page.locator('#readerToolbar').boundingBox()).y;
    await figer(page, 'dark');
    await page.addInitScript(() => { window.__TAURI__ = { window: { getCurrentWindow: () => ({}) } }; });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/chapitre.html?manga=ref-0&chapter=c2&source=weebcentral', { waitUntil: 'load' });
    await expect(page.locator('.reader-page-img').first()).toBeVisible();
    await expect(page.locator('html')).toHaveClass(/tauri-app/);
    expect(await haut()).toBe((await page.locator('#inko-titlebar').boundingBox()).height);
});

test('quitter le lecteur pendant un téléchargement ne le perd pas', async ({ page }) => {
    await figer(page, 'dark');
    await page.goto('/chapitre.html?manga=ref-0&chapter=c2&source=weebcentral', { waitUntil: 'load' });
    await expect(page.locator('.reader-page-img').first()).toBeVisible();
    await page.evaluate(() => {
        const vrai = window.Downloads.download;
        window.Downloads.download = (...a) => new Promise((ok) => setTimeout(ok, 60000)).then(() => vrai.apply(window.Downloads, a));
    });
    await page.locator('#btnDownload').click();
    await expect(page.locator('#btnDownload .lecteur-pct')).toHaveText('0%');
    expect(await page.evaluate(() => window.DlFile.liste().map((i) => i.chapterId))).toEqual(['c2']);
    await page.goto('/downloads.html', { waitUntil: 'load' });
    await expect.poll(() => page.evaluate(() => window.Downloads.has('c2')), { timeout: 40000 }).toBe(true);
    expect(await page.evaluate(() => window.DlFile.liste().length)).toBe(0);
});
