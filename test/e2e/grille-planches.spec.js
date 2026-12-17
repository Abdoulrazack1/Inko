// LEC-05 : la grille de toutes les planches, pour voir le chapitre d'un coup
// d'œil et sauter à une page. Série et planches simulées.
const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: 'block' });
const planche = (n) => `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000"><rect width="700" height="1000" fill="#eee"/><text x="50" y="500" font-size="200">${n}</text></svg>`;

for (const [nom, width, height] of [['téléphone', 390, 844], ['bureau', 1280, 800]]) test('ouvrir la grille et sauter à une planche : ' + nom, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: Array.from({ length: 24 }, (_, i) => ({ url: `https://gp.invalid/${i + 1}.jpg` })) } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'gp1', chapter: '1' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-gp(\?|$)/, (r) => r.fulfill({ json: { id: 'm-gp', title: 'Série grille', tags: [], langs: [], cover: '' } }));
    await page.route(/\.invalid/, (r) => r.fulfill({ body: planche(r.request().url().match(/(\d+)\.jpg/)?.[1] || '?'), contentType: 'image/svg+xml' }));
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    await page.goto('/chapitre.html?manga=m-gp&chapter=gp1&source=weebcentral&page=3', { waitUntil: 'domcontentloaded' });
    await page.locator('[data-mode="page"]').first().waitFor({ state: 'attached' });
    await page.evaluate(() => window.setMode?.('page') || document.querySelector('[data-mode="page"]').click());

    await page.locator('#btnGrillePlanches').click();
    const feuille = page.locator('.mh-feuille');
    await expect(feuille.locator('.mh-feuille-titre')).toHaveText('Toutes les planches · 24');
    const cases = feuille.locator('.reader-grille-case');
    await expect(cases).toHaveCount(24);
    await expect(feuille.locator('.reader-grille-case.active')).toHaveAttribute('data-arg', '3');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await cases.nth(16).click();
    await expect(feuille).toHaveCount(0);
    await expect(page.locator('.reader-nav-page strong')).toHaveText('17');

    // G rouvre la grille, sur la nouvelle planche ; G la referme.
    await page.keyboard.press('g');
    await expect(page.locator('.mh-feuille .reader-grille-case.active')).toHaveAttribute('data-arg', '17');
    await expect(page.locator('.mh-feuille.ouverte')).toHaveCount(1);   // Échap n'est écouté qu'une fois la feuille ouverte
    await page.keyboard.press('Escape');
    await expect(page.locator('.mh-feuille')).toHaveCount(0);
});
