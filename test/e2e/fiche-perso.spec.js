// BIB-07/08 : modifier la fiche et la couverture, avec la vraie base et un vrai navigateur.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('corriger la fiche, importer une couverture, la retrouver, revenir à la source', async ({ page }) => {
    test.setTimeout(90000);   // plusieurs pages chargées d’affilée
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/sources\/mangadex\/mangas\/perso-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'perso-e2e', title: 'Titre source', author: 'Autrice', description: 'Résumé source', tags: ['Action'], status: 'ongoing', cover: '' } }));
    await page.route(/\/mangas\/perso-e2e\/chapters/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
    await page.route(/\/artwork\?/, (r) => r.fulfill({ json: { banner: null, cover: null, title: null } }));
    await page.goto('/bibliotheque.html');
    await page.evaluate(() => window.API.ready);   // la session s'ouvre toute seule, il faut l'attendre
    await page.evaluate(() => window.API.me.addFavorite('perso-e2e', { source: 'mangadex', title: 'Titre source' }));
    await page.goto('/serie.html?id=perso-e2e&source=mangadex');

    const ouvrir = async () => { await page.locator('#btnFavorite').click(); await page.locator('#btnPerso').click(); };
    await ouvrir();
    await page.locator('#perso-title').fill('Mon titre');
    await page.locator('#perso-tags').fill('Cuisine, Voyage');
    // Une vraie image, plus grande que la limite : le navigateur doit la réduire.
    const png = await page.evaluate(() => {
        const c = document.createElement('canvas'); c.width = 1500; c.height = 2000;
        const x = c.getContext('2d');
        for (let i = 0; i < 4000; i++) { x.fillStyle = `hsl(${i * 7},80%,50%)`; x.fillRect((i * 97) % 1500, (i * 61) % 2000, 60, 60); }
        return c.toDataURL('image/png').split(',')[1];
    });
    await page.locator('.perso-fichier input').setInputFiles({ name: 'c.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await expect(page.locator('.perso-couv[aria-pressed="true"]')).toContainText('Importée');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator('.perso-modal [type=submit]').click();
    await expect(page.locator('.serie-title')).toHaveText('Mon titre');

    await page.reload();
    await expect(page.locator('.serie-title')).toHaveText('Mon titre');
    await expect(page.locator('.serie-title-tags')).toContainText('Cuisine');
    await expect(page.locator('.serie-cover img')).toHaveAttribute('src', /^data:image\/jpeg/);
    await page.goto('/bibliotheque.html');
    const carte = page.locator('.lib2-card[data-manga-id="perso-e2e"]');
    await expect(carte).toContainText('Mon titre');

    await page.goto('/serie.html?id=perso-e2e&source=mangadex');
    await ouvrir();
    await page.locator('[data-source-fiche]').click();
    await expect(page.locator('.serie-title')).toHaveText('Titre source');
    await page.evaluate(() => window.API.me.removeFavorite('perso-e2e'));
});
