// La barre du bas du lecteur au téléphone : une rangée, un curseur utilisable, rien qui dépasse.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block' });

for (const largeur of [320, 390]) test(`une seule rangée à ${largeur} px`, async ({ page }) => {
    await page.setViewportSize({ width: largeur, height: 760 });
    await figer(page, 'dark');
    await page.goto('/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1');
    const barre = page.locator('.reader-navigation, #readerNavigation').first();
    await expect(page.locator('#pageScrub')).toBeVisible();
    expect((await page.locator('#pageScrub').boundingBox()).width).toBeGreaterThan(80);
    const boites = await barre.locator('button:visible').evaluateAll((l) => l.map((b) => { const r = b.getBoundingClientRect(); return { g: r.left, d: r.right, l: r.width, h: r.height, dehors: b.scrollWidth > b.clientWidth + 1 }; }));
    expect(boites.length).toBe(3);
    for (const b of boites) {
        expect(b.l).toBeGreaterThanOrEqual(44); expect(b.h).toBeGreaterThanOrEqual(44);
        expect(b.dehors).toBe(false); expect(b.g).toBeGreaterThanOrEqual(0); expect(b.d).toBeLessThanOrEqual(largeur);
    }
    await page.getByRole('button', { name: 'Page suivante' }).click();
    await expect(barre).toContainText('2 / 4');
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
});
