// MAJ-02 et MAJ-03 : heures calmes, résumé du jour et priorité d'une série, avec le vrai serveur.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('régler le silence et le résumé, les retrouver, grouper une série', async ({ page }) => {
    test.setTimeout(90000);
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/sources\/mangadex\/mangas\/prio-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'prio-e2e', title: 'Série groupée', tags: [], status: 'ongoing', cover: '' } }));
    await page.route(/\/mangas\/prio-e2e\/chapters/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
    await page.goto('/notifications.html');
    // Au téléphone, ces réglages sont dans une feuille, derrière « ⋯ ».
    const reglages = async () => { await page.locator('[data-actions-plus]').click(); await page.getByRole('menuitem', { name: 'Réglages des notifications' }).click(); };
    await reglages();
    await expect(page.locator('#ntCalmeDe')).toBeDisabled();
    const enregistre = () => page.waitForResponse((r) => r.url().includes('/me/notif-prefs') && r.request().method() === 'PUT' && r.ok());
    await Promise.all([enregistre(), page.locator('#ntCalme').check()]);
    await Promise.all([enregistre(), page.locator('#ntCalmeA').selectOption('8')]);
    await Promise.all([enregistre(), page.locator('#ntResume').selectOption('19')]);
    await page.reload();
    await reglages();
    await expect(page.locator('#ntCalme')).toBeChecked();
    await expect(page.locator('#ntCalmeA')).toHaveValue('8');
    await expect(page.locator('#ntResume')).toHaveValue('19');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    await page.evaluate(async () => { await window.API.notifications.setPrefs({ calme: null, resume: null }); await window.API.me.addFavorite('prio-e2e', { source: 'mangadex', title: 'Série groupée' }); });

    await page.goto('/serie.html?id=prio-e2e&source=mangadex');
    await page.locator('#btnFavorite').click();
    const alertes = page.locator('#btnNotify .serie-pop-val');
    await expect(alertes).toHaveText('Immédiates');
    await page.locator('#btnNotify').click();
    await expect(alertes).toHaveText('Groupées');
    await page.reload();
    await page.locator('#btnFavorite').click();
    await expect(alertes).toHaveText('Groupées');
    await page.locator('#btnNotify').click();
    await expect(alertes).toHaveText('En sourdine');
    await page.evaluate(() => window.API.me.removeFavorite('prio-e2e'));
});
