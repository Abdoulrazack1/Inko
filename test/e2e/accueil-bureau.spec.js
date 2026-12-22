// UXD-26 : au bureau, « Reprendre » tient en 240 px, avec trois reprises.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
const IMG = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#2e5b60"/><circle cx="100" cy="80" r="40" fill="#fff"/></svg>')}`;

test('trois reprises, couvertures entières, motif quand l’image manque', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const noms = ['Le Passeur de lune et les sept îles du bout du monde', 'Sans image', 'Troisième', 'Quatrième', 'Cinquième'];
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: noms.map((title, i) => ({ mangaId: 'ab' + i, title, source: 'mangadex', status: 'reading', cover: i === 1 ? '' : IMG })) }));
    await page.route(/\/me\/progress(\?|$)/, (r) => r.fulfill({ json: Object.fromEntries(noms.map((_, i) => ['ab' + i, { chapterId: 'c' + i, chapter: String(i + 1), page: 4, totalPages: 20, source: 'mangadex', updatedAt: new Date(Date.now() - i * 36e5).toISOString() }])) }));
    await page.route(/\/mangas\/ab1(\?|$)/, (r) => r.fulfill({ json: { id: 'ab1', title: 'Sans image', cover: '' } }));
    await page.goto('/accueil.html');
    const lattes = page.locator('.latte');
    await expect(lattes.first()).toBeVisible();
    await expect(page.locator('.latte:visible')).toHaveCount(3);
    expect((await page.locator('.etagere').boundingBox()).height).toBe(240);
    const img = await lattes.first().locator('img').boundingBox();
    expect(Math.round(img.width / img.height * 100)).toBe(67);   // une couverture entière, pas une tranche
    await expect(lattes.nth(1).locator('img')).toHaveCount(0);
    expect(await lattes.nth(1).evaluate((l) => getComputedStyle(l, '::before').backgroundImage)).toContain('radial-gradient');
    // Le bouton suit toujours la reprise qu'on regarde.
    await lattes.nth(2).hover();
    await expect(page.locator('.etagere-cta')).toContainText('Troisième');
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.latte:visible')).toHaveCount(5);
});

// UXD-45 : une seule reprise, et ses boutons tiennent dans le bandeau.
test('une seule reprise : les boutons sont dans le bandeau, au téléphone le principal prend sa ligne', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [{ mangaId: 'ab0', title: 'Le Passeur de lune et les sept îles du bout du monde, édition complète', source: 'mangadex', status: 'reading', cover: IMG }] }));
    await page.route(/\/me\/progress(\?|$)/, (r) => r.fulfill({ json: { ab0: { chapterId: 'c0', chapter: '3', page: 4, totalPages: 20, source: 'mangadex', updatedAt: new Date().toISOString() } } }));
    await page.goto('/accueil.html');
    const cta = page.locator('.etagere-cta');
    await expect(cta).toBeVisible();
    const boite = (s) => page.locator(s).first().boundingBox();
    const [bandeau, bouton, ou, retirer] = [await boite('.etagere'), await boite('.etagere-cta'), await boite('.latte-ou'), await boite('[data-retirer]')];
    expect(bouton.y + bouton.height).toBeLessThanOrEqual(bandeau.y + bandeau.height);
    expect(bouton.y).toBeGreaterThanOrEqual(ou.y + ou.height);
    expect(retirer.x + retirer.width).toBeLessThanOrEqual(bandeau.x + bandeau.width);
    await cta.click({ trial: true });
    await page.setViewportSize({ width: 390, height: 844 });
    const [large, fiche, ret] = [await boite('.etagere-cta'), await boite('.etagere-fiche'), await boite('[data-retirer]')];
    expect(large.width).toBeGreaterThan(340);
    expect(Math.abs((fiche.y + fiche.height / 2) - (ret.y + ret.height / 2))).toBeLessThan(6);
    // Le pied de page est une rangée, pas une deuxième page.
    expect((await boite('.site-footer')).height).toBeLessThan(330);
});
