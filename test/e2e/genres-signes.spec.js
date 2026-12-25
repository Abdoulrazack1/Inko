// UXD-85 : un signe au pinceau et une teinte par genre, sur la tuile et sur la page.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { pireContraste } = require('../helpers/fond-reel');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const GENRES = ['Action', 'Adventure', 'Comedy', 'Drama', 'Eastern', 'Ecchi', 'Fantasy', 'Game', 'Harem', 'Historical', 'Horror', 'Isekai', 'Josei',
    'Martial Arts', 'Mecha', 'Mystery', 'Psychological', 'Reincarnation', 'Romance', 'School Life', 'Sci-fi', 'Seinen', 'Shoujo', 'Slice of Life',
    'Sports', 'Supernatural', 'Tragedy', 'Xuanhuan'];

async function preparer(page, theme) {
    await figer(page, theme === 'contrast' ? 'light' : theme);
    if (theme === 'contrast') await page.addInitScript(() => { const p = JSON.parse(localStorage.getItem('mh_prefs') || '{}'); localStorage.setItem('mh_prefs', JSON.stringify({ ...p, theme: 'contrast' })); });
    await page.route(/mangas\/tags/, (r) => r.fulfill({ json: GENRES.map((name) => ({ id: name, name, group: 'genre' })) }));
}

test('dix-neuf genres courants d’abord, tous à la demande, et la page garde le signe', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await preparer(page, 'light');
    await page.goto('/recherche.html');
    const zone = page.getByRole('region', { name: 'Par genre' });
    const liens = zone.getByRole('link');
    await expect(liens).toHaveCount(19);
    // Le nom lu à voix haute est celui du genre, en français et sans le caractère du décor.
    await expect(zone.getByRole('link', { name: 'Surnaturel', exact: true })).toBeVisible();
    // Le lien, lui, garde le nom que la source connaît.
    await expect(zone.getByRole('link', { name: 'Tranche de vie' })).toHaveAttribute('href', /nom=Slice%20of%20Life/i);
    await expect(zone.getByRole('link', { name: 'Xuanhuan' })).toHaveCount(0);
    const signe = (l) => l.evaluate((e) => ({ texte: getComputedStyle(e, '::before').content.split(' / ')[0], fond: getComputedStyle(e).backgroundColor }));
    const tuile = await signe(zone.getByRole('link', { name: 'Romance' }));
    expect(tuile.texte).toBe('"恋"');

    const tous = zone.getByRole('button', { name: 'Tous les genres' });
    await tous.click();
    await expect(liens).toHaveCount(27);      // le genre pour adultes reste écarté
    await expect(liens.nth(19)).toBeFocused();   // le premier qui vient d'apparaître
    await zone.getByRole('button', { name: 'Moins de genres' }).click();
    await expect(liens).toHaveCount(19);
    await expect(tous).toBeFocused();

    await zone.getByRole('link', { name: 'Romance' }).click();
    await expect(page.locator('h1')).toHaveText('Romance');
    expect(await signe(page.locator('#geAffiche'))).toEqual(tuile);
});

test('la grille d’attente occupe la même place que la vraie', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await preparer(page, 'dark');
    let ouvrir;
    const attente = new Promise((r) => { ouvrir = r; });
    await page.route(/mangas\/tags/, async (r) => { await attente; return r.fallback(); });
    await page.goto('/recherche.html');
    const grille = page.locator('.se-genres');
    await expect(grille).toHaveAttribute('aria-hidden', 'true');
    const avant = (await grille.boundingBox()).height;
    ouvrir();
    await expect(page.locator('.se-genres a')).toHaveCount(9);
    expect((await grille.boundingBox()).height).toBe(avant);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const theme of ['light', 'dark', 'amoled', 'contrast']) {
    test(`noms et boutons lisibles, thème ${theme}`, async ({ page }) => {
        const seuil = theme === 'contrast' ? 7 : 4.5;
        for (const width of [390, 1280]) {
            await page.setViewportSize({ width, height: 900 });
            await preparer(page, theme);
            await page.goto('/recherche.html');
            await expect(page.locator('.se-genres a')).toHaveCount(width < 640 ? 9 : 19);
            await page.locator('.se-tous-genres').click();
            await page.evaluate(() => document.fonts.ready);
            // Les noms qui passent le plus près du signe, et les teintes extrêmes.
            for (const nom of ['Adventure', 'Comedy', 'Supernatural', 'Psychological']) {
                const sel = `.se-genres a[href$="${nom}"]`;
                await page.locator(sel).evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));   // pas sous la barre du bas
                expect(await pireContraste(page, sel), `${nom} en ${width} px`).toBeGreaterThanOrEqual(seuil);
            }
            await page.goto('/genre.html?nom=Adventure');
            await expect(page.locator('#geSource')).toContainText('Sur ');
            await page.evaluate(() => document.fonts.ready);
            // « Genre » ne se répète pas sous le bandeau du téléphone.
            for (const sel of ['.ge-affiche h1', ...(width > 768 ? ['.ge-sur'] : []), '#geSource', '#geCatalogue']) {
                expect(await pireContraste(page, sel), `${sel} en ${width} px`).toBeGreaterThanOrEqual(seuil);
            }
        }
    });
}

test('une seule source : la croix et l’image se rangent au bout du champ', async ({ page }) => {
    for (const [largeur, marge] of [[1280, 20], [390, 12]]) {
        await page.setViewportSize({ width: largeur, height: 844 });
        await preparer(page, 'light');
        await page.goto('/recherche.html');
        await expect(page.locator('#seSources')).toBeHidden();
        const champ = await page.locator('#seInput').boundingBox(), image = await page.getByRole('button', { name: 'Chercher avec une image' }).boundingBox();
        const reste = champ.x + champ.width - (image.x + image.width);
        expect(reste).toBeGreaterThanOrEqual(0);
        expect(reste).toBeLessThan(marge);
    }
});
