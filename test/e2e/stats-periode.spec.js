// STA-02 : comparer deux périodes, au choix.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
// Le serveur range les lectures par jour à l'heure de STATS_TZ (Paris par
// défaut) ; le navigateur doit compter ses jours à la même heure. Sans ça,
// entre 23 h et minuit UTC, la lecture du jour tombait « demain » et le test
// échouait sur une base neuve.
test.use({ serviceWorkers: 'block', timezoneId: 'Europe/Paris' });

test('statistiques : ce mois, puis des dates choisies', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/stats.html');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    await page.evaluate(() => API.me.markChapter({ mangaId: 'sp-1', chapterId: 'sp-c1', chapter: '1', source: 'mangadex' }));
    await page.reload();
    const lus = page.locator('.sp-table tbody tr').first().locator('td');
    await expect(lus.nth(0)).not.toHaveText('0');
    await page.getByRole('button', { name: 'Choisir les dates' }).click();
    const champ = (p, b) => page.locator(`[data-p="${p}"][data-b="${b}"]`);
    await champ(0, 'du').fill('2020-01-11'); await champ(0, 'au').fill('2020-01-20');
    await expect(champ(1, 'du')).toHaveValue('2020-01-01');
    await expect(champ(1, 'au')).toHaveValue('2020-01-10');
    await expect(lus.nth(0)).toHaveText('0');
    await expect(page.locator('.sp-table tbody tr').nth(3).locator('td').first()).toHaveText('non mesuré');
    await champ(1, 'au').fill('2020-01-05');
    await expect(page.locator('.sp-note')).toContainText('10 et 5 jours');
    await champ(0, 'au').fill('2019-01-01');
    await expect(page.locator('.sp-resultat')).toContainText('doit suivre');
    await page.getByRole('button', { name: 'Ce mois', exact: true }).click();
    await expect(lus.nth(0)).not.toHaveText('0');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.INKO_CAPTURE) { await page.locator('#stPeriode').scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.INKO_CAPTURE }); }
    await page.evaluate(() => API.me.deleteHistoryEntry('sp-1'));
});
