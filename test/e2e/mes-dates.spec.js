// FIC-14 : début, fin et relectures d'une série, avec le vrai serveur et la vraie base de test.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', timezoneId: 'Europe/Paris' });

test('mes dates : proposées d’après les lectures, enregistrées, refusées si incohérentes', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/sources\/[^/]+\/mangas\/dates-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'dates-e2e', title: 'Série datée', description: '', genres: [], authors: [], cover: '' } }));
    await page.route(/\/mangas\/dates-e2e\/chapters/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
    await page.goto('/serie.html?id=dates-e2e&source=mangadex');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    await page.evaluate(() => API.me.markChapter({ mangaId: 'dates-e2e', chapterId: 'dates-c1', chapter: '1', source: 'mangadex' }));
    await page.reload();

    const bloc = page.locator('#mesDates');
    await expect(bloc).toBeVisible();
    const aujourdhui = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
    await expect(bloc.locator('.md-proposition')).toContainText('commencée le');
    await bloc.getByRole('button', { name: 'Reprendre' }).click();
    await expect(bloc.locator('[name="debut"]')).toHaveValue(aujourdhui);

    // Une fin avant le début est refusée, et dite.
    await bloc.locator('[name="fin"]').fill('2020-01-01');
    await bloc.getByRole('button', { name: 'Enregistrer mes dates' }).click();
    await expect(bloc.locator('.md-erreur')).toHaveText('La fin doit suivre le début.');

    await bloc.locator('[name="fin"]').fill(aujourdhui);
    await bloc.locator('[name="relectures"]').fill('2');
    await bloc.getByRole('button', { name: 'Enregistrer mes dates' }).click();
    await expect(bloc.locator('.md-erreur')).toBeHidden();
    await expect.poll(() => page.evaluate(async () => (await API.me.datesLecture('dates-e2e')).relectures)).toBe(2);

    await page.reload();
    await expect(bloc.locator('[name="debut"]')).toHaveValue(aujourdhui);
    await expect(bloc.locator('[name="fin"]')).toHaveValue(aujourdhui);
    await expect(bloc.locator('[name="relectures"]')).toHaveValue('2');
    await expect(bloc.locator('.md-proposition')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.INKO_CAPTURE) { await bloc.scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.INKO_CAPTURE }); }

    await page.evaluate(async () => { await API.me.deleteDatesLecture('dates-e2e'); await API.me.deleteHistoryEntry('dates-e2e'); });
});
