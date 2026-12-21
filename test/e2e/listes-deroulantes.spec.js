// UXD-12 : les listes déroulantes sont dessinées par Inko, sans perdre le clavier.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const ouvrir = async (page) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [{ mangaId: 'ld', title: 'Une série', source: 'mangadex', status: 'reading', cover: '' }] }));
    await page.goto('/bibliotheque.html');
    await expect(page.locator('.lib2-card')).toHaveCount(1);
};
const listeOuverte = (page, id) => page.evaluate((x) => document.getElementById(x).matches(':open'), id);

test('au bureau : la liste suit le thème, et ses touches ne sortent pas', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await ouvrir(page);
    test.skip(!await page.evaluate(() => CSS.supports('appearance', 'base-select')), 'navigateur sans base-select');
    const tri = page.locator('#libSort');
    await tri.click();
    expect(await listeOuverte(page, 'libSort')).toBe(true);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    const fuites = await page.evaluate(() => { window.__t = []; document.addEventListener('keydown', (e) => window.__t.push(e.key)); return window.__t.length; });
    expect(fuites).toBe(0);
    await page.keyboard.press('h');         // « h » mène à l'accueil hors d'une liste
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    expect(await listeOuverte(page, 'libSort')).toBe(false);
    expect(await page.evaluate(() => window.__t)).toEqual([]);
    await expect(page).toHaveURL(/bibliotheque/);
    await expect(tri).not.toHaveValue('recent');
});

test('au téléphone : une feuille en bas, et Échap ne ferme qu’elle', async ({ browser }) => {
    const contexte = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', baseURL: test.info().project.use.baseURL, storageState: test.info().project.use.storageState });
    const page = await contexte.newPage();
    await ouvrir(page);
    test.skip(!await page.evaluate(() => CSS.supports('appearance', 'base-select')), 'navigateur sans base-select');
    await page.locator('#btnLibFilters').click();
    await page.locator('#libSort').click();
    expect(await listeOuverte(page, 'libSort')).toBe(true);
    const ligne = await page.locator('#libSort option').last().boundingBox();
    expect(ligne.height).toBeGreaterThanOrEqual(44);
    expect(ligne.y + ligne.height).toBeGreaterThan(780);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE.replace('.png', '-2.png') });
    await page.keyboard.press('Escape');
    expect(await listeOuverte(page, 'libSort')).toBe(false);
    await expect(page.locator('#libFilterPanel')).toBeVisible();
    await contexte.close();
});
