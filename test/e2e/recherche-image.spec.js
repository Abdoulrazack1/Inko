// DEC-12 : retrouver une œuvre avec une image, sur la page Recherche.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });

const LECTEUR = '/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1';
const image = (buffer) => ({ name: 'capture.png', mimeType: 'image/png', buffer });
const planches = (page) => page.evaluate(async () => (window.MHImagesVues ? (await window.MHImagesVues.planches()).map((p) => p.page) : null));

test('une capture de la fiche rend la série, une capture du lecteur rend la page', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/serie.html?id=ref-0&source=weebcentral');
    await page.waitForFunction(() => { const i = /** @type {HTMLImageElement} */ (document.querySelector('.serie-cover img, .fiche-couv img, .affiche img:not(.decor img)')); return !i || (i.complete && i.naturalWidth > 0); });
    await page.waitForTimeout(500);
    const fiche = await page.screenshot();
    await page.goto(LECTEUR);
    await expect(page.locator('.reader-page-img').first()).toHaveJSProperty('complete', true);
    await expect.poll(() => planches(page), { timeout: 15000 }).toEqual([1]);
    const lecteur = await page.screenshot();

    await page.goto('/recherche.html');
    const bouton = page.getByRole('button', { name: 'Chercher avec une image' });
    await bouton.click();
    await expect(page.getByRole('heading', { name: 'Retrouve une œuvre avec une image' })).toBeVisible();
    await expect(page.locator('#seResults')).toBeHidden();
    const choix = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Choisir une image' }).click();
    await (await choix).setFiles(image(fiche));
    const trouve = page.locator('.se-i-trouve');
    await expect(trouve).toContainText('Le Passeur de lune');
    await expect(trouve).toContainText('Couverture');
    await expect(page.locator('.se-i-cadre')).toBeVisible();
    await expect(trouve.getByRole('link', { name: 'Voir la fiche' })).toHaveAttribute('href', /serie\.html\?id=ref-0&source=weebcentral/);
    const axe = await bloquantes(page);
    expect(axe.nombre, axe.rapport).toBe(0);

    await page.locator('#seImageFichier').setInputFiles(image(lecteur));
    await expect(trouve).toContainText('Chapitre 1, page 1');
    await expect(trouve.getByRole('link', { name: 'Ouvrir cette page' })).toHaveAttribute('href', /chapitre\.html\?manga=ref-0&chapter=c1/);

    // Écrire un titre ramène à la recherche ordinaire.
    await page.locator('#seInput').fill('lune');
    await expect(page.locator('#seImage')).toBeHidden();
    await expect(page.locator('#seResults')).toBeVisible();
});

test('rien dans la bibliothèque : les catalogues ; un fichier illisible le dit', async ({ page }) => {
    await figer(page, 'light');
    await page.route(/\/api\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [] }));
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [{ id: 'weebcentral', name: 'Weeb Central', type: 'manga', lang: 'en', capabilities: ['popular', 'search'], version: '1.0.0', baseUrl: 'https://x.invalid' }] }));
    await page.route(/\/api\/sources\/weebcentral\/mangas\/popular/, (r) => r.fulfill({ json: { results: /offset=0/.test(r.request().url()) ? [3, 5].map((n) => ({ id: 'cat-' + n, title: 'Catalogue ' + n, cover: `https://couvertures.invalid/${n}.jpg` })) : [] } }));
    await page.goto('/recherche.html');
    const couverture = await page.evaluate(async () => {
        const i = new Image(); i.src = '/api/img?u=' + encodeURIComponent('https://couvertures.invalid/5.jpg'); await i.decode();
        const c = document.createElement('canvas'); c.width = 300; c.height = 450; c.getContext('2d').drawImage(i, 0, 0, 300, 450);
        return c.toDataURL('image/png').split(',')[1];
    });
    await page.locator('#seImageBtn').click();
    await page.locator('#seImageFichier').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('pas une image') });
    await expect(page.locator('#mh-toasts')).toContainText('Cette image ne s’ouvre pas');
    await page.locator('#seImageFichier').setInputFiles(image(Buffer.from(couverture, 'base64')));
    await expect(page.getByRole('heading', { name: 'Rien de ressemblant dans ta bibliothèque' })).toBeVisible();
    await page.getByRole('button', { name: 'Chercher dans les catalogues' }).click();
    await expect(page.locator('.se-i-trouve')).toContainText('Catalogue 5');
    await expect(page.locator('.se-i-sur')).toHaveText('Trouvé');
    await page.keyboard.press('Escape');
    if (await page.locator('#seImage').isVisible()) await page.getByRole('button', { name: 'Fermer la recherche par image' }).click();
    await expect(page.locator('#seImage')).toBeHidden();
    await expect(page.locator('#seResults')).toBeVisible();
});

test('la lecture privée n’est pas retenue ; effacer l’historique oublie les planches', async ({ page }) => {
    await figer(page, 'light');
    await page.route(/\/api\/me\/clear-history/, (r) => r.fulfill({ json: { ok: true } }));
    await page.addInitScript(() => { if (!sessionStorage.getItem('essai')) { sessionStorage.setItem('essai', '1'); sessionStorage.setItem('inko_incognito', '1'); } });
    await page.goto(LECTEUR);
    await expect.poll(() => page.evaluate(() => !!window.MHImagesVues), { timeout: 15000 }).toBe(true);
    await page.waitForTimeout(1500);
    expect(await planches(page)).toEqual([]);
    await page.evaluate(() => sessionStorage.setItem('inko_incognito', '0'));
    await page.reload();
    await expect.poll(() => planches(page), { timeout: 15000 }).toEqual([1]);
    await page.evaluate(() => window.API.me.clearHistory());
    await expect.poll(() => planches(page)).toEqual([]);
});
