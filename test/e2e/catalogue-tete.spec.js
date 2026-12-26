// UXD-109 : sans filtre, le catalogue s'ouvre sur les cinq plus populaires de la source.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const SERIES = Array.from({ length: 24 }, (_, i) => ({
    id: 't' + i, title: 'Série ' + (i + 1), cover: `https://couvertures.invalid/${i % 8}.jpg`, author: 'Autrice ' + (i + 1),
    status: i % 2 ? 'completed' : 'ongoing', year: 2020 + (i % 5), tags: ['Aventure'],
}));
async function ouvrir(page, { largeur = 1280, theme = 'dark', series = SERIES, avant = async () => {} } = {}) {
    const fiches = [];
    await page.setViewportSize({ width: largeur, height: 844 });
    await figer(page, theme);
    await page.route(/\/api\/.*mangas\/search/, (r) => {
        const de = +(new URL(r.request().url()).searchParams.get('offset') || 0);
        return r.fulfill({ json: { total: 240, results: de ? series.map((s) => ({ ...s, id: s.id + '-' + de, title: s.title + ' bis' })) : series } });
    });
    await page.route(/\/mangas\/t\d+(\?|$)/, (r) => {
        const id = /t\d+$/.exec(new URL(r.request().url()).pathname)[0];
        fiches.push(id);
        return r.fulfill({ json: { ...SERIES.find((s) => s.id === id), description: 'Résumé de ' + id + '.' } });
    });
    await avant();
    await page.goto('/catalogue.html');
    await expect(page.locator('#resultsGrid .manga-card:not(.mh-sq)').first()).toBeVisible();
    return fiches;
}
const tete = (page) => page.locator('.cat-tete:not(.ct-attente)');

test('PC : cinq séries en tête, la grille reprend à la sixième', async ({ page }) => {
    const fiches = await ouvrir(page);
    await expect(tete(page).locator('.ct-une')).toHaveCount(5);
    await expect(page.locator('#resultsGrid .manga-card')).toHaveCount(19);
    await expect(page.locator('#resultsGrid .manga-card-title').first()).toHaveText('Série 6');
    const dit = page.locator('.ct-dit');
    await expect(dit).toContainText('N° 1 sur Weeb Central');
    await expect(dit.locator('.ct-resume')).toHaveText('Résumé de t0.');
    // Seule la fiche de la série montrée est demandée.
    expect(fiches).toEqual(['t0']);

    const haut = () => page.locator('#resultsGrid .manga-card').first().evaluate((e) => /** @type {HTMLElement} */ (e).offsetTop);
    const avant = await haut();
    await page.locator('.ct-une').nth(3).hover();
    await expect(dit.locator('.ct-titre')).toHaveText('Série 4');
    await expect(dit.locator('.ct-resume')).toHaveText('Résumé de t3.');
    await expect(page.locator('.ct-une.choisie')).toHaveCount(1);
    expect(await haut()).toBe(avant);
    // Au clavier aussi ; Entrée ouvre la fiche.
    await page.locator('.ct-une a').nth(1).focus();
    await expect(dit.locator('.ct-titre')).toHaveText('Série 2');
    await expect(page.locator('.ct-une a').nth(1)).toHaveAttribute('href', 'serie.html?id=t1&source=weebcentral');
    const { nombre, rapport } = await bloquantes(page);
    expect(nombre, rapport).toBe(0);
});

test('« Suivre » ajoute la série montrée, puis le dit', async ({ page }) => {
    /** @type {any} */ let recu = null;
    await ouvrir(page, { avant: () => page.route(/\/api\/me\/favorites(\?|$)/, (r) => {
        if (r.request().method() !== 'POST') return r.fallback();
        recu = r.request().postDataJSON();
        return r.fulfill({ json: { ok: true } });
    }) });
    await page.locator('.ct-une').nth(1).hover();
    await expect(page.locator('.ct-titre')).toHaveText('Série 2');
    await page.locator('.ct-dit').getByRole('button', { name: 'Suivre' }).click();
    await expect(page.locator('.ct-suivie')).toHaveText('Dans ta bibliothèque');
    expect(recu).toMatchObject({ mangaId: 't1', title: 'Série 2', source: 'weebcentral' });
    expect(recu.cover).toContain('couvertures.invalid');
});

test('« Suivre » est là même quand la session arrive après la grille', async ({ page }) => {
    await ouvrir(page, { avant: () => page.route(/\/api\/auth\/local/, async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); return r.continue(); }) });
    await expect(page.locator('.ct-dit').getByRole('button', { name: 'Suivre' })).toBeVisible();
});

test('la source garde son vrai nom même quand la liste des sources arrive après', async ({ page }) => {
    await ouvrir(page, { avant: () => page.route(/\/api\/sources(\?|$)/, async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); return r.continue(); }) });
    await expect(page.locator('.ct-rang')).toHaveText('N° 1 sur Weeb Central');
    await expect(page.locator('.ct-nom')).toHaveText('Les plus populaires sur Weeb Central');
});

test('un filtre, un autre tri ou trop peu de séries : la grille seule', async ({ page }) => {
    await ouvrir(page);
    await expect(tete(page)).toHaveCount(1);
    await page.locator('#sortSelect').selectOption('alpha');
    await expect(tete(page)).toHaveCount(0);
    await expect(page.locator('#resultsGrid .manga-card:not(.mh-sq)')).toHaveCount(24);
    await expect(page.locator('#resultsGrid .manga-card-title').first()).toHaveText('Série 1');
    await page.locator('#sortSelect').selectOption('popularity');
    await expect(tete(page)).toHaveCount(1);
    await page.unroute(/\/api\/.*mangas\/search/);
    await page.route(/\/api\/.*mangas\/search/, (r) => r.fulfill({ json: { total: 7, results: SERIES.slice(0, 7) } }));
    await page.reload();
    await expect(page.locator('#resultsGrid .manga-card:not(.mh-sq)')).toHaveCount(7);
    await expect(page.locator('.cat-tete')).toHaveCount(0);
});

test('une œuvre pour adultes encore voilée reste dans la grille', async ({ page }) => {
    await ouvrir(page, { series: SERIES.map((s, i) => (i === 1 ? { ...s, contentRating: 'pornographic', tags: ['Hentai'] } : s)) });
    await expect(page.locator('.ct-une b')).toHaveText(['1', '3', '4', '5', '6']);
    await expect(page.locator('#resultsGrid .manga-card-title').first()).toHaveText('Série 2');
});

test('téléphone : cinq cartes qui défilent, rien ne dépasse', async ({ page }) => {
    await ouvrir(page, { largeur: 390, theme: 'light' });
    await expect(page.getByRole('heading', { name: 'Les plus populaires sur Weeb Central' })).toBeVisible();
    await expect(page.locator('.ct-dit')).toBeHidden();
    const carte = /** @type {any} */ (await page.locator('.ct-une').first().boundingBox());
    expect(carte.width).toBeLessThan(390);
    expect(carte.height).toBeGreaterThan(120);
    // La grille reste sur le premier écran.
    expect(/** @type {any} */ (await page.locator('#resultsGrid .manga-card').first().boundingBox()).y).toBeLessThan(560);
    await page.locator('.ct-une').nth(4).scrollIntoViewIfNeeded();
    await expect(page.locator('.ct-une').nth(4)).toBeInViewport({ ratio: .9 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const { nombre, rapport } = await bloquantes(page);
    expect(nombre, rapport).toBe(0);
});

test('retour arrière : la tête revient avec la grille', async ({ page }) => {
    await ouvrir(page);
    await expect(tete(page)).toHaveCount(1);
    await page.evaluate(() => { location.href = '/confidentialite.html'; });
    await page.waitForURL(/confidentialite/);
    await page.goBack();
    await expect(tete(page).locator('.ct-une')).toHaveCount(5);
    await expect(page.locator('#resultsGrid .manga-card-title').first()).toHaveText('Série 6');
});

test('ouvrir une série d’une autre source, puis revenir : le catalogue garde la sienne', async ({ page }) => {
    await ouvrir(page);
    await page.goto('/serie.html?id=t1&source=mangadex');
    await expect(page.locator('h1')).toContainText('Série 2');
    expect(await page.evaluate(() => window.API.sources.current)).toBe('mangadex');
    await page.goto('/catalogue.html');
    await expect(page.locator('.ct-nom')).toHaveText('Les plus populaires sur Weeb Central');
});

test('une série à lire chez l’éditeur le dit, puis quitte la tête à la visite suivante (MBW-11)', async ({ page }) => {
    await ouvrir(page, { avant: async () => {
        await page.addInitScript(() => localStorage.setItem('mh_source', 'mangadex'));
        await page.route(/\/api\/sources\/mangadex\/mangas\/t\d+\/chapters/, (r) => {
            const vide = /\/t0\//.test(r.request().url());
            return r.fulfill({ json: vide ? { total: 0, results: [], externes: 24 } : { total: 1, results: [{ id: 'c1', chapter: 1 }], externes: 0 } });
        });
    } });
    await expect(page.locator('.ct-ailleurs')).toContainText('24 chapitres sur le site de l’éditeur');
    await expect(page.locator('.ct-une').first().locator('small')).toContainText('Chez l’éditeur');
    await expect(page.locator('.ct-une').nth(1).locator('small')).not.toContainText('Chez l’éditeur');
    await page.goto('/catalogue.html?page=1');
    await expect(page.locator('.ct-une strong').first()).toHaveText('Série 2');
    await expect(page.locator('#resultsGrid .manga-card').first().locator('.mc-ailleurs')).toHaveText('Chez l’éditeur');
});
