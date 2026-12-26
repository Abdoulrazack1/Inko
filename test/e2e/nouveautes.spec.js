// MAJ-01 et MAJ-04 : agir sur tout un groupe de sorties, et régler une catégorie.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('tout marquer lu, annuler, tout télécharger, régler une catégorie', async ({ page }) => {
    test.setTimeout(90000);
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => true }));
    const favs = ['n1', 'n2'].map((id, i) => ({ mangaId: id, title: 'Sortie ' + (i + 1), source: 'mangadex', status: 'reading', cover: '', category: 'Semaine', notify: true, latestAt: new Date(Date.now() - 1000).toISOString(), lastChapter: 3, unreadCount: 2 }));
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: favs }));
    await page.route(/\/mangas\/n\d\/chapters/, (r) => { const m = r.request().url().match(/n\d/)[0]; r.fulfill({ json: { results: [3, 2, 1].map((n) => ({ id: `${m}-c${n}`, chapter: n, lang: 'fr' })), total: 3 } }); });
    await page.route(/\/chapters\/n\d-c\d/, (r) => r.abort());
    await page.goto('/bibliotheque.html');
    await page.evaluate(async () => { window.DlFile.enPause() || window.DlFile.basculerPause(); for (const m of ['n1', 'n2']) await window.API.me.markChaptersBulk(m, [{ chapterId: m + '-c1', chapter: 1 }]); });
    await page.locator('.lib2-tab[data-tab="updates"]').click();
    const lus = () => page.evaluate(async () => { const l = await window.API.me.readChapters(); return [(l.n1 || []).length, (l.n2 || []).length]; });

    await page.locator('[data-nouv="lu"]').first().click();
    await page.getByRole('button', { name: 'Tout marquer lu' }).last().click();
    await expect(page.locator('.undo-bar-texte')).toContainText('4 chapitre(s)');
    expect(await lus()).toEqual([3, 3]);
    await page.locator('.undo-bar-action').click();
    await expect.poll(lus).toEqual([1, 1]);   // celui lu AVANT le reste

    await page.locator('[data-nouv="dl"]').first().click();
    await page.getByRole('button', { name: 'Télécharger', exact: true }).last().click();
    await expect.poll(() => page.evaluate(() => window.DlFile.liste().map((c) => c.chapterId).sort())).toEqual(['n1-c2', 'n1-c3', 'n2-c2', 'n2-c3']);

    await page.locator('#updCategories summary').click();
    const choix = page.locator('[data-rythme="Semaine"]');
    await Promise.all([page.waitForResponse((r) => r.url().includes('/me/notif-prefs') && r.request().method() === 'PUT' && r.ok()), choix.selectOption('168')]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    expect(await page.evaluate(async () => (await window.API.notifications.prefs()).categories)).toEqual({ Semaine: 168 });
    await page.evaluate(async () => { await window.API.notifications.setPrefs({ categories: {} }); window.DlFile.vider(); for (const m of ['n1', 'n2']) await window.API.me.unmarkChaptersBulk(m, [m + '-c1']); });
});
