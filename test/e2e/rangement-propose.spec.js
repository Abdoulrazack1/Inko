'use strict';
// BIB-22 : un rangement proposé d'après les genres, validé à la main.
// Favoris, fiches et rangement sont simulés : rien n'est écrit.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

test.use({ serviceWorkers: 'block' });

test('proposer un rangement, en décocher une partie, ranger le reste', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await passerPremierLancement(page, { consentement: true });
    const favs = [
        { mangaId: 'rgA', title: 'Alpha', source: 'mangadex', status: 'reading', cover: '' },
        { mangaId: 'rgB', title: 'Bêta', source: 'mangadex', status: 'reading', cover: '' },
        { mangaId: 'rgC', title: 'Gamma', source: 'mangadex', status: 'reading', cover: '' },
        { mangaId: 'rgD', title: 'Delta', source: 'mangadex', status: 'reading', cover: '' },
        { mangaId: 'rgE', title: 'Epsilon', source: 'mangadex', status: 'reading', cover: '' },
        { mangaId: 'rgF', title: 'Zêta', source: 'mangadex', status: 'reading', cover: '' },
    ];
    const genres = { rgA: ['Romance'], rgB: ['Romance'], rgC: ['Romance', 'Comédie'], rgD: ['Sport'], rgE: ['Sport'], rgF: ['Sport'] };
    const ranges = [];
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: favs }));
    await page.route(/\/me\/read-chapters(\?|$)/, (r) => r.fulfill({ json: {} }));
    await page.route(/\/sources\/mangadex\/mangas\/rg[A-F]$/, (r) => {
        const id = r.request().url().split('/').pop();
        return r.fulfill({ json: { id, title: id, tags: genres[id] } });
    });
    await page.route(/\/me\/favorites\/category-bulk$/, (r) => { ranges.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true } }); });
    await page.route(/\/me\/settings$/, (r) => (r.request().method() === 'PUT' ? r.fulfill({ json: { ok: true } }) : r.continue()));
    await page.goto('/bibliotheque.html');
    await expect(page.locator('[data-manga-id="rgA"]')).toBeVisible();

    await page.locator('#btnLibMore').click();
    await page.locator('#btnLibCats').click();
    await page.getByRole('button', { name: 'Proposer un rangement…' }).click();
    const liste = page.locator('.rangement-liste li');
    await expect(liste).toHaveCount(2);
    await expect(liste.nth(0)).toContainText('Romance');
    await expect(liste.nth(0)).toContainText('nouvelle catégorie · 3 séries');
    await expect(liste.nth(0)).toContainText('Alpha, Bêta, Gamma');
    // On ne garde que « Sport ».
    await liste.nth(0).getByRole('checkbox').uncheck();
    await page.getByRole('button', { name: 'Ranger la sélection' }).click();
    await expect(page.locator('.rangement-liste')).toHaveCount(0);
    expect(ranges).toEqual([{ mangaIds: ['rgD', 'rgE', 'rgF'], category: 'Sport' }]);
    await expect(page.locator('[data-manga-id="rgD"] .lib2-cat')).toHaveText('Sport');
    await expect(page.locator('[data-manga-id="rgA"] .lib2-cat')).toHaveCount(0);
});
