// Une couverture pour adultes reste voilée partout où elle apparaît, et ne se dévoile ni au survol ni dans l'aperçu.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR', viewport: { width: 1280, height: 844 } });

const OEUVRES = [
    { id: 'n1', title: 'Pour tous', author: 'Mori Aki', cover: 'https://couvertures.invalid/1.jpg', contentRating: 'safe', year: 2021 },
    { id: 'n2', title: 'Pour adultes', author: 'Mori Aki', cover: 'https://couvertures.invalid/2.jpg', contentRating: 'erotica', year: 2020 },
];
async function preparer(page) {
    const fiches = [];
    await figer(page, 'dark');
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [{ id: 'mangadex', name: 'MangaDex', type: 'manga', capabilities: ['search'] }] }));
    await page.route(/\/api\/.*mangas\/(search|popular)/, (r) => r.fulfill({ json: { total: 2, results: OEUVRES } }));
    await page.route(/\/mangas\/n[12](\?|$)/, (r) => {
        const id = /n[12]$/.exec(new URL(r.request().url()).pathname)[0];
        fiches.push(id);
        return r.fulfill({ json: { ...OEUVRES.find((o) => o.id === id), description: 'Résumé.' } });
    });
    return fiches;
}
/** Le flou réellement appliqué à l'image, et l'étiquette posée dessus. */
const voile = (carte, cadre) => carte.locator(cadre).evaluate((c) => ({
    flou: getComputedStyle(c.querySelector('img')).filter.includes('blur'),
    mot: getComputedStyle(c, '::after').content.replace(/"/g, ''),
    // L'étiquette couvre l'image : elle ne se retrouve pas coupée dans un coin.
    place: getComputedStyle(c, '::after').transform,
}));

for (const [nom, adresse, carte, cadre] of [
    ['catalogue', '/catalogue.html', '#resultsGrid .manga-card:not(.mh-sq)', '.manga-card-cover'],
    ['genre', '/genre.html?nom=Romance', '.ge-carte', '.se-cover'],
    ['auteur', '/auteur.html?nom=Mori%20Aki', '.au-carte', '.se-cover'],
]) {
    test(`${nom} : la couverture pour adultes est voilée, l’autre non`, async ({ page }) => {
        await preparer(page);
        await page.goto(adresse);
        const cartes = page.locator(carte);
        await expect(cartes).toHaveCount(2);
        const de = (t) => cartes.filter({ hasText: t });
        expect(await voile(de('Pour adultes'), cadre)).toEqual({ flou: true, mot: '+18', place: 'none' });
        expect((await voile(de('Pour tous'), cadre)).flou).toBe(false);

        // L'ouvrir demande d'abord.
        await de('Pour adultes').locator('a[data-nsfw]').last().click();
        const question = page.getByRole('dialog', { name: 'Contenu adulte' });
        await expect(question).toBeVisible();
        await question.getByRole('button', { name: 'Annuler' }).click();
        await expect(question).toBeHidden();
        expect(page.url()).toContain(adresse.split('?')[0]);

        await page.evaluate(() => window.MH.setNsfwAllowed(true));
        await page.reload();
        await expect(cartes).toHaveCount(2);
        expect((await voile(de('Pour adultes'), cadre)).flou).toBe(false);
    });
}

test('ni le survol ni l’aperçu ne la dévoilent', async ({ page }) => {
    const fiches = await preparer(page);
    await page.goto('/catalogue.html');
    const adulte = page.locator('#resultsGrid .manga-card', { hasText: 'Pour adultes' });
    await expect(adulte).toBeVisible();
    await adulte.hover();
    await page.waitForTimeout(600);
    expect(fiches).toEqual([]);

    await adulte.locator('.manga-card-link').focus();
    await page.keyboard.press(' ');
    await expect(page.locator('.ar-couv')).toHaveCSS('filter', /blur/);
    await page.getByRole('button', { name: 'Ouvrir la fiche' }).click();
    await expect(page.getByText('Cette œuvre est classée contenu adulte (+18)', { exact: false })).toBeVisible();
    expect(page.url()).toContain('/catalogue.html');
});

test('une source entièrement pour adultes suffit à voiler', async ({ page }) => {
    await preparer(page);
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [{ id: 'mangadex', name: 'Une source', type: 'manga', nsfw: true, capabilities: ['search'] }] }));
    await page.goto('/auteur.html?nom=Mori%20Aki');
    await expect(page.locator('.au-carte[data-nsfw]')).toHaveCount(2);
});

test('recherche : cliquer la couverture d’une œuvre pour adultes demande d’abord', async ({ page }) => {
    await preparer(page);
    await page.route(/\/api\/search-all/, (r) => r.fulfill({ json: { query: 'mori', results: OEUVRES.map((o) => ({ ...o, source: 'mangadex', sourceName: 'MangaDex' })) } }));
    await page.goto('/recherche.html?q=mori');
    const carte = page.locator('.se-card', { hasText: 'Pour adultes' });
    await expect(carte).toHaveAttribute('data-nsfw', '1');
    await carte.locator('.se-cover').click();
    const question = page.getByRole('dialog', { name: 'Contenu adulte' });
    await expect(question).toBeVisible();
    await question.getByRole('button', { name: 'Annuler' }).click();
    await expect(question).toBeHidden();
    expect(page.url()).toContain('/recherche.html');

    // Une œuvre pour tous s'ouvre au même endroit, sans question.
    await page.locator('.se-card', { hasText: 'Pour tous' }).locator('.se-cover').click();
    await page.waitForURL(/serie\.html\?id=n1/);
});
