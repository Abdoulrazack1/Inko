// BIB-10 : ranger les catégories à la souris, et un tri propre à chacune.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('glisser une catégorie, puis deux catégories triées différemment', async ({ page }) => {
    test.setTimeout(90000);
    await passerPremierLancement(page, { consentement: true });
    const fav = (id, title, category, j) => ({ mangaId: id, title, category, source: 'mangadex', status: 'reading', cover: '', addedAt: new Date(2026, 0, j).toISOString() });
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [fav('a', 'Zèbre', 'Alpha', 9), fav('b', 'Abeille', 'Alpha', 1), fav('c', 'Loup', 'Beta', 2), fav('d', 'Chat', 'Gamma', 3)] }));
    const ouvrir = async () => { await page.goto('/bibliotheque.html'); await expect(page.locator('#libCats [data-cat="Gamma"]')).toBeAttached({ timeout: 20000 }); };
    const onglets = () => page.locator('#libCats [data-cat]').evaluateAll((l) => l.map((b) => b.dataset.cat).filter((c) => !c.startsWith('__')));
    await ouvrir();
    await page.evaluate(() => window.API.me.saveSettings({ libCategories: ['Alpha', 'Beta', 'Gamma'], libCatReglages: '' }));
    await ouvrir();
    expect(await onglets()).toEqual(['Alpha', 'Beta', 'Gamma']);

    await page.locator('#libCatEdit').click();
    const lignes = page.locator('.lib-catmgr-list li');
    await expect(lignes).toHaveCount(3);
    await page.waitForTimeout(500);                 // la feuille finit de monter
    const de = await lignes.nth(2).locator('.lib-catmgr-poignee').boundingBox(), vers = await lignes.nth(0).boundingBox();
    await page.mouse.move(de.x + 8, de.y + 8); await page.mouse.down();
    await page.mouse.move(de.x + 8, vers.y + 30, { steps: 5 });
    const enregistre = page.waitForResponse((r) => r.url().includes('/me/settings') && r.request().method() === 'PUT');
    await page.mouse.move(de.x + 8, vers.y + 3, { steps: 5 }); await page.mouse.up();
    await enregistre;
    expect(await onglets()).toEqual(['Gamma', 'Alpha', 'Beta']);
    await page.locator('#catPropre').check();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    await page.getByRole('button', { name: 'Terminé' }).click();

    const tri = () => page.locator('#libSort').inputValue();
    const trier = (v) => page.evaluate((x) => { const s = document.getElementById('libSort'); s.value = x; s.dispatchEvent(new Event('change', { bubbles: true })); }, v);
    const aller = (c) => page.locator(`#libCats [data-cat="${c}"]`).click();
    await aller('Alpha'); await trier('title');
    await aller('Beta'); expect(await tri()).toBe('recent');
    await aller('Alpha'); expect(await tri()).toBe('title');
    await page.waitForTimeout(500);

    // Un autre appareil du même compte : rien en mémoire locale.
    await page.evaluate(() => Object.keys(localStorage).filter((k) => /libCat|libFiltres/.test(k) || (localStorage[k] || '').includes('libCatReglages')).forEach((k) => localStorage.removeItem(k)));
    await ouvrir();
    expect(await onglets()).toEqual(['Gamma', 'Alpha', 'Beta']);
    await aller('Beta'); await aller('Alpha');
    expect(await tri()).toBe('title');
    await page.evaluate(() => window.API.me.saveSettings({ libCategories: [], libCatReglages: '' }));
});
