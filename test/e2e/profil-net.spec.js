// UXD-61 : le profil sans cartes empilées, au PC et au téléphone.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

for (const [nom, l, h, theme] of [['bureau', 1440, 900, 'dark'], ['téléphone', 390, 844, 'light']]) test(`la vue d’ensemble respire : ${nom}`, async ({ page }) => {
    await page.setViewportSize({ width: l, height: h });
    await figer(page, theme);
    await page.goto('/profil.html');
    await expect(page.locator('.fav-item')).toHaveCount(6);
    const styles = await page.locator('#tab-overview .card').evaluateAll((es) => es.map((e) => { const c = getComputedStyle(e); return [c.backgroundColor, c.borderLeftWidth, c.boxShadow].join(); }));
    for (const s of styles) expect(s).toBe('rgba(0, 0, 0, 0),0px,none');
    // Les couvertures sont assez grandes pour se reconnaître ; au téléphone la rangée défile seule.
    expect((await page.locator('.fav-item img').first().boundingBox())?.width).toBeGreaterThan(l > 1000 ? 130 : 100);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    // Les sections sont des titres : on y va directement avec un lecteur d'écran.
    await expect(page.locator('#tab-overview').getByRole('heading', { level: 2 })).toHaveText(['Dernière lecture', 'Activité de lecture', 'Genres préférés', 'Derniers succès', 'Favoris récents', 'Historique de lecture', 'Mon dernier avis']);
    await expect(page.locator('#badgesMini .badge-item').first()).toHaveText(/\S/);
});

test('l’historique du profil au téléphone : filtres lisibles, gestes assez grands', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await figer(page, 'dark');
    // Sans ça, l'essai dépendrait de ce que les autres ont lu avant lui.
    await page.route(/\/api\/me\/events/, (r) => r.fulfill({ json: [3, 2, 1].map((n) => ({ type: 'read', mangaId: 'ref-1', chapterId: `c${n}`, source: 'weebcentral', at: `2026-12-01T0${n + 5}:00:00Z`, metadata: { chapter: n } })) }));
    await page.goto('/profil.html#tab-history');
    const retirer = page.getByRole('button', { name: /^Retirer « / }).first();
    await expect(retirer).toBeVisible();
    expect((await retirer.boundingBox())?.width).toBeGreaterThanOrEqual(44);
    for (const b of await page.locator('.hqf-btn, .history-filter-pills .tag').all()) expect((await b.boundingBox())?.height).toBeLessThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('sans aucune lecture, « Dernière lecture » le dit au lieu de rester vide', async ({ page }) => {
    await figer(page, 'dark');
    await page.route(/\/api\/(v\d+\/)?me\/progress(\?|$)/, (r) => r.fulfill({ json: {} }));
    await page.goto('/profil.html');
    await expect(page.locator('.last-read-card')).toContainText('Aucune lecture pour l\'instant.');
    await expect(page.locator('.last-read-card').getByRole('link', { name: 'Explorer le catalogue' })).toBeVisible();
});
