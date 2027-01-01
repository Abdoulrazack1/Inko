// BIB-03 : une liste intelligente se voit pendant qu'on la règle.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

for (const [nom, l, h] of [['bureau', 1280, 800], ['téléphone', 390, 844]]) test(`régler une liste intelligente en voyant le résultat : ${nom}`, async ({ page }) => {
    await page.setViewportSize({ width: l, height: h });
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/collections.html');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    await page.evaluate(async (l) => {
        await API.me.addFavorite(`la-1-${l}`, { source: 'mangadex', title: `Aperçu Un ${l}` });
        await API.me.addFavorite(`la-2-${l}`, { source: 'weebcentral', title: `Aperçu Deux ${l}` });
        for (const n of [1, 2]) await API.me.setCategory(`la-${n}-${l}`, { category: `Aperçu ${l}` });
    }, l);
    try {
        await page.reload();
        await page.getByRole('button', { name: /Nouvelle liste|Créer une liste/ }).first().click();
        await page.getByText('Liste intelligente').click();
        await expect(page.locator('#listApercuCompte')).toContainText('Choisis au moins un critère');
        await page.locator('#listRuleCategory').fill(`Aperçu ${l}`);
        await expect(page.locator('#listApercuSeries')).toContainText(`Aperçu Un ${l}`);
        await page.locator('#listRuleSource').selectOption('weebcentral');
        await expect(page.locator('#listApercuSeries')).not.toContainText(`Aperçu Un ${l}`);
        await expect(page.locator('#listApercuSeries')).toContainText(`Aperçu Deux ${l}`);
        await page.locator('#listRuleNonLus').selectOption('25');
        await expect(page.locator('#listApercuCompte')).toHaveText('Aucune série ne correspond pour l’instant.');
        await expect(page.locator('#listSave')).toBeInViewport();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (process.env.INKO_CAPTURE) { await page.locator('#listRuleNonLus').selectOption(''); await page.locator('#listRuleSource').selectOption(''); await page.waitForTimeout(600); await page.screenshot({ path: `${process.env.INKO_CAPTURE}-${l}.png` }); }
    } finally {
        await page.evaluate(async (l) => { await API.me.removeFavorite(`la-1-${l}`); await API.me.removeFavorite(`la-2-${l}`); }, l);
    }
});

// Des réglages tout prêts : un appui ouvre la fenêtre remplie, et l'idée prise s'en va.
for (const [nom, l, h] of [['bureau', 1280, 800], ['téléphone', 390, 844]]) test(`une liste toute prête se crée en deux appuis : ${nom}`, async ({ page }) => {
    await page.setViewportSize({ width: l, height: h });
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/collections.html');
    const idee = page.locator('.ls-idee', { hasText: 'Coups de cœur' });
    await expect(idee).toBeVisible();
    if (process.env.INKO_CAPTURE) { await page.waitForTimeout(900); await page.screenshot({ path: `${process.env.INKO_CAPTURE}idees-${l}.png`, fullPage: true }); }
    await idee.click();
    await expect(page.locator('#listModalTitle')).toHaveText('Nouvelle liste');
    await expect(page.locator('#listName')).toHaveValue('Coups de cœur');
    await expect(page.locator('#listRuleRating')).toHaveValue('5');
    await page.locator('#listSave').click();
    try {
        await expect(page.locator('#listsGrid')).toContainText('Coups de cœur');
        await expect(idee).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (process.env.INKO_CAPTURE) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.INKO_CAPTURE}prise-${l}.png`, fullPage: true }); }
    } finally {
        await page.evaluate(async () => { for (const x of await API.me.lists()) if (x.name === 'Coups de cœur') await API.me.deleteList(x.id); });
    }
});
