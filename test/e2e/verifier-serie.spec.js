// FIC-07 : « Vérifier les chapitres » laisse sa date et son résultat sous
// l'en-tête, et les retrouve au rechargement. Série, favori et vérification
// sont simulés : rien n'est écrit dans le compte de test.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('la dernière vérification reste écrite, échec compris', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const hier = new Date(Date.now() - 864e5 - 3600e3).toISOString();
    await page.route(/\/sources\/[^/]+\/mangas\/verif-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'verif-e2e', title: 'Série vérifiée', description: '', genres: [], authors: [], cover: '' } }));
    await page.route(/\/mangas\/verif-e2e\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 've1', chapter: 1, title: 'Un', lang: 'fr', pages: 5 }], total: 1 } }));
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [{ mangaId: 'verif-e2e', source: 'mangadex', title: 'Série vérifiée', status: 'reading', checkedAt: hier }] }));
    let reponse = { updates: [{ mangaId: 'verif-e2e', hasNew: false, unreadCount: 0 }], failures: [] };
    await page.route(/\/me\/updates\?/, (r) => r.fulfill({ json: reponse }));

    await page.goto('/serie.html?id=verif-e2e&source=mangadex');
    await page.locator('[data-tab="chapitres"]').click();
    const ligne = page.locator('#chapVerif');
    await expect(ligne).toHaveText('Dernière vérification il y a 1 j');

    await page.locator('#chapPlus').click();
    await page.getByRole('menuitem', { name: 'Vérifier les chapitres' }).click();
    await expect(ligne).toHaveText("Dernière vérification à l'instant : série à jour");
    await expect(ligne).not.toHaveClass(/ko/);

    reponse = { updates: [], failures: [{ mangaId: 'verif-e2e', error: 'HTTP 503' }] };
    await page.locator('#chapPlus').click();
    await page.getByRole('menuitem', { name: 'Vérifier les chapitres' }).click();
    await expect(ligne).toHaveText("Dernière vérification à l'instant : échec : HTTP 503");
    await expect(ligne).toHaveClass(/ko/);

    await page.reload();
    await page.locator('[data-tab="chapitres"]').click();
    await expect(page.locator('#chapVerif')).toHaveText("Dernière vérification à l'instant : échec : HTTP 503");
    await page.evaluate(() => localStorage.removeItem('inko_verif:mangadex:verif-e2e'));
});
