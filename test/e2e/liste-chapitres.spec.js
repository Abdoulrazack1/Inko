// FIC-01, FIC-04 : la liste des chapitres, avec le vrai serveur et la vraie base.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
test('choisir des chapitres au téléphone, les marquer lus, et les retrouver après rechargement', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/sources\/[^/]+\/mangas\/liste-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'liste-e2e', title: 'Série longue', description: '', genres: [], authors: [], cover: '' } }));
    const results = [12, 11, 10, 7, 6, 5, 4, 3, 1].map((n) => ({ id: 'lc' + n, chapter: n, title: 'Titre du chapitre ' + n, lang: 'fr', pages: 20, publishedAt: '2026-01-01' }));
    await page.route(/\/mangas\/liste-e2e\/chapters/, (r) => r.fulfill({ json: { results, total: 9 } }));
    await page.goto('/serie.html?id=liste-e2e&source=mangadex');
    // Un essai précédent les a peut-être déjà marqués : on repart de zéro.
    await page.evaluate(async (ids) => { await window.API.ready; await window.API.me.unmarkChaptersBulk('liste-e2e', ids); }, results.map((c) => c.id));
    await page.reload();
    await page.locator('[data-tab="chapitres"]').click();
    await expect(page.locator('#chapManquants')).toHaveText('Absents de cette source : 2, 8–9');
    await page.locator('#chapSelect').click();
    await page.locator('.chapter-row').nth(1).click();
    await page.locator('.chapter-row').nth(4).click({ modifiers: ['Shift'] });
    await page.locator('#chapSelect').scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const enregistre = page.waitForResponse(/read-chapters\/bulk/);
    await page.locator('[data-sel="lus"]').click();
    await expect(page.locator('.chapter-row--read')).toHaveCount(4);
    await enregistre;   // l'écran n'attend pas le serveur, le rechargement si
    await page.reload(); await page.locator('[data-tab="chapitres"]').click();
    await expect(page.locator('.chapter-row--read')).toHaveCount(4);
});
