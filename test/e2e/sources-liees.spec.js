// BIB-09 : une série, plusieurs sources, une seule progression, et le relais quand la sienne se tait.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const ch = (p, l) => l.map((n) => ({ id: p + n, chapter: n, title: '', lang: 'fr', pages: 20 }));
async function monter(page, { liees = [{ source: 'mangadex', id: 'md-1' }], muette = false } = {}) {
    await passerPremierLancement(page, { consentement: true });
    const etat = { liees, muette, puts: [], pages: [] };
    const fav = () => ({ mangaId: 'liee-e2e', source: 'weebcentral', title: 'Alpha', cover: '', category: null, status: 'reading', notify: true, etiquettes: [], perso: null, liees: etat.liees });
    await page.route(/\/sources\/weebcentral\/mangas\/liee-e2e(\?|$)/, (r) => (etat.muette ? r.fulfill({ status: 502, json: { error: 'muette' } }) : r.fulfill({ json: { id: 'liee-e2e', title: 'Alpha', description: '', genres: [], cover: '' } })));
    await page.route(/\/sources\/weebcentral\/mangas\/liee-e2e\/chapters/, (r) => (etat.muette ? r.fulfill({ status: 502, json: { error: 'muette' } }) : r.fulfill({ json: { results: ch('w', [2, 1]), total: 2 } })));
    await page.route(/\/sources\/mangadex\/mangas\/md-1(\?|$)/, (r) => r.fulfill({ json: { id: 'md-1', title: 'Alpha (MD)', description: '', genres: [], cover: '' } }));
    await page.route(/\/sources\/mangadex\/mangas\/md-1\/chapters/, (r) => r.fulfill({ json: { results: ch('m', [4, 3, 2, 1]), total: 4 } }));
    await page.route(/\/sources\/[^/]+\/mangas\/search/, (r) => r.fulfill({ json: { results: /mangadex/.test(r.request().url()) ? [{ id: 'md-1', title: 'Alpha' }] : [] } }));
    await page.route(/\/sources\/[^/]+\/chapters\/[^/]+\/pages/, (r) => { etat.pages.push(new URL(r.request().url()).pathname.replace('/api', '')); r.fulfill({ json: { pages: [1, 2].map((n) => ({ url: `https://planches.invalid/${n}.jpg` })) } }); });
    await page.route(/planches\.invalid|\/api\/img/, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"/>' }));
    await page.route(/\/anilist\//, (r) => r.fulfill({ json: { items: [], data: { Page: { media: [] }, Media: null } } }));
    await page.route(/\/me\/read-chapters$/, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { 'liee-e2e': [{ chapterId: 'w1', chapter: 1 }] } }) : r.fulfill({ json: { ok: true } })));
    await page.route(/\/me\/favorites(\?|$)/, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: [fav()] }) : r.continue()));
    await page.route(/\/me\/favorites\/liee-e2e\/sources/, (r) => { etat.liees = r.request().postDataJSON().sources; etat.puts.push(etat.liees); r.fulfill({ json: { ok: true, liees: etat.liees } }); });
    return etat;
}
const FICHE = '/serie.html?id=liee-e2e&source=weebcentral';
const ids = (page) => page.locator('.chapter-row').evaluateAll((l) => l.map((a) => a.dataset.chap));

test('lier une source depuis la fiche, puis la délier', async ({ page }) => {
    const etat = await monter(page, { liees: [] });
    await page.goto(FICHE);
    await page.locator('[data-tab="chapitres"]').click();
    await expect.poll(() => ids(page)).toEqual(['w2', 'w1']);
    await page.locator('#btnFavorite').click();
    await page.getByRole('menuitem', { name: 'Sources de la série…' }).click();
    const feuille = page.getByRole('dialog', { name: 'Sources de la série' });
    await feuille.getByRole('button', { name: 'Chercher sur mes autres sources' }).click();
    await expect(feuille).toContainText('4 chapitres, jusqu’au 4');
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    await feuille.getByRole('button', { name: /^Lier / }).click();
    await expect(feuille.getByRole('button', { name: /^Délier / })).toHaveCount(1);
    expect(etat.puts).toEqual([[{ source: 'mangadex', id: 'md-1' }]]);
    await expect.poll(() => ids(page)).toEqual(['@mangadex~m4', '@mangadex~m3', 'w2', 'w1']);
    await feuille.getByRole('button', { name: /^Délier / }).click();
    await expect.poll(() => ids(page)).toEqual(['w2', 'w1']);
});

test('le lecteur passe de sa source à l’autre sans changer de série', async ({ page }) => {
    const etat = await monter(page);
    await page.goto(FICHE);
    await page.locator('[data-tab="chapitres"]').click();
    await expect.poll(() => ids(page)).toEqual(['@mangadex~m4', '@mangadex~m3', 'w2', 'w1']);
    await expect(page.locator('.chapter-row').nth(2).getByRole('button', { name: '2 versions' })).toBeVisible();
    await page.locator('.chapter-row').nth(2).locator('.chapter-num').click();
    await expect(page).toHaveURL(/chapitre\.html\?.*chapter=w2/);
    await expect(page).toHaveTitle(/2$/);
    await page.keyboard.press('n');
    await expect(page).toHaveURL(/manga=liee-e2e.*%40mangadex~m3|manga=liee-e2e.*@mangadex~m3/);
    await expect(page).toHaveTitle(/3$/);
    expect(etat.pages).toContain('/sources/mangadex/chapters/m3/pages');
});

test('sa source ne répond plus : la fiche et les chapitres viennent de l’autre', async ({ page }) => {
    const etat = await monter(page);
    await page.goto(FICHE);   // la bibliothèque est mise en réserve
    await expect(page.locator('.serie-title')).toHaveText('Alpha');
    etat.muette = true;
    await page.reload();
    await expect(page.locator('.serie-title')).toHaveText('Alpha (MD)');
    await expect(page.locator('.chap-relais')).toContainText('ne répond pas');
    await page.locator('[data-tab="chapitres"]').click();
    await expect.poll(() => ids(page)).toEqual(['@mangadex~m4', '@mangadex~m3', '@mangadex~m2', '@mangadex~m1']);
    // Le 1, lu chez elle, reste lu ici.
    await expect(page.locator('.chapter-row').nth(3)).toHaveClass(/chapter-row--read/);
});
