// UXD-40 : la fiche au téléphone — l'essentiel à côté de la couverture, l'action et le résumé sur toute la largeur.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

for (const width of [320, 390]) test(`la fiche à ${width} px`, async ({ page }) => {
    await figer(page, 'light');
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/serie.html?id=ref-0&source=weebcentral', { waitUntil: 'load' });
    await expect(page.locator('.btn-reprise')).toBeVisible();
    const b = async (s) => { const r = await page.locator(s).boundingBox(); return { g: r.x, d: r.x + r.width, h: r.y, b: r.y + r.height }; };
    const couv = await b('.serie-cover'), titre = await b('.serie-title'), action = await b('.btn-reprise'), resume = await b('.serie-desc-short');
    expect(titre.g).toBeGreaterThan(couv.d);
    expect(Math.abs(titre.h - couv.h)).toBeLessThan(8);
    expect(action.h).toBeGreaterThanOrEqual(couv.b);
    for (const x of [action, resume]) expect([Math.round(x.g), Math.round(x.d)]).toEqual([16, width - 16]);
    expect(resume.h).toBeGreaterThan(action.b);
    expect(action.b).toBeLessThan(500);
});
