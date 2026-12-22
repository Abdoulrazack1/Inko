// FIC-12 : la rangée des couvertures par tome, chacune en grand, et celle qu'on choisit. Tout est simulé.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const COUVS = [['1', 'ja'], ['1', 'fr'], ['2', 'ja'], ['3', 'ja'], ['4', 'ja'], [null, 'ja']].map(([tome, langue], i) => ({ tome, langue, url: `https://uploads.mangadex.org/covers/x/${i}.jpg`, vignette: `https://uploads.mangadex.org/covers/x/${i}.jpg.512.jpg` }));
async function fiche(page, { suivie = true } = {}) {
    await passerPremierLancement(page, { consentement: true });
    const demandes = { couvertures: [], perso: [] };
    await page.route(/\/sources\/[^/]+\/mangas\/couv-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'couv-e2e', title: 'Alpha', author: 'A', description: '', genres: [], cover: '' } }));
    await page.route(/\/mangas\/couv-e2e\/chapters/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
    await page.route(/\/anilist\//, (r) => r.fulfill({ json: { items: [], data: { Page: { media: [] }, Media: null } } }));
    await page.route(/\/api\/img/, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="#357"/></svg>' }));
    await page.route(/\/fiche\/couvertures/, (r) => { demandes.couvertures.push(new URL(r.request().url()).searchParams.get('titre')); r.fulfill({ json: { couvertures: COUVS, site: 'https://mangadex.org/title/x' } }); });
    await page.route(/\/me\/favorites\/couv-e2e\/perso/, (r) => { const f = r.request().postDataJSON(); demandes.perso.push(f); r.fulfill({ json: { perso: Object.keys(f).length ? f : null } }); });
    if (suivie) await page.route(/\/me\/favorites(\?|$)/, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: [{ mangaId: 'couv-e2e', source: 'mangadex', title: 'Alpha', cover: '', category: null, status: 'reading', notify: true, etiquettes: [], perso: null }] }) : r.continue()));
    return demandes;
}

test('au PC : la rangée, les flèches, agrandir, et choisir sa couverture', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const demandes = await fiche(page);
    await page.goto('/serie.html?id=couv-e2e&source=mangadex');
    const bloc = page.locator('#couverturesBlock');
    // La langue qui a tous ses tomes passe avant la sienne, qui n'en a qu'un.
    await expect(bloc.locator('.couv')).toHaveText(['Tome 1', 'Tome 2', 'Tome 3', 'Tome 4', 'Illustration']);
    await bloc.getByRole('button', { name: 'Français' }).click();
    await expect(bloc.locator('.couv')).toHaveCount(1);
    await bloc.getByRole('button', { name: 'Japonais' }).click();
    await bloc.locator('.couv').nth(1).click();
    const vue = page.getByRole('dialog', { name: 'Couvertures des tomes' });
    await expect(vue.locator('[data-nom]')).toHaveText('Tome 2');
    await page.keyboard.press('ArrowRight');
    await expect(vue.locator('[data-nom]')).toHaveText('Tome 3');
    await expect(vue.locator('[data-rang]')).toHaveText('3 sur 5');
    await expect.poll(() => vue.locator('.couv-piste').evaluate((e) => Math.round(e.scrollLeft / e.clientWidth))).toBe(2);
    await vue.getByRole('button', { name: 'Couverture suivante' }).click();
    await expect(vue.locator('[data-nom]')).toHaveText('Tome 4');
    await page.keyboard.press('ArrowLeft');
    await expect(vue.locator('[data-nom]')).toHaveText('Tome 3');
    await page.waitForTimeout(500);
    await vue.locator('.couv-page').nth(2).click();
    await expect(vue.locator('.couv-page.grand')).toHaveCount(1);
    await vue.getByRole('button', { name: 'Choisir comme couverture' }).click();
    await expect(vue).toHaveCount(0);
    await expect(page.locator('#mh-bandeau')).toContainText('nouvelle couverture');
    await page.locator('#mh-bandeau').getByRole('button', { name: 'Annuler' }).click();
    await expect.poll(() => demandes.perso).toEqual([{ cover: COUVS[3].url }, {}]);
});

test('au téléphone, depuis une autre source : rien ne part avant de le demander', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const demandes = await fiche(page, { suivie: false });
    await page.goto('/serie.html?id=couv-e2e&source=gutendex');
    const bloc = page.locator('#couverturesBlock');
    await expect(bloc).toContainText('Le titre de la série sera envoyé à MangaDex.');
    await page.waitForTimeout(300);
    expect(demandes.couvertures).toEqual([]);
    await bloc.getByRole('button', { name: 'Les chercher' }).click();
    await expect(bloc.locator('.couv')).toHaveCount(5);
    expect(demandes.couvertures).toEqual(['Alpha']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await bloc.locator('.couv').first().click();
    const vue = page.getByRole('dialog', { name: 'Couvertures des tomes' });
    await expect(vue.getByRole('button', { name: 'Choisir comme couverture' })).toHaveCount(0);   // pas dans la bibliothèque
    await page.goBack();
    await expect(vue).toHaveCount(0);
});
