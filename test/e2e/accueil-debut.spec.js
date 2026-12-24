// ============================================================
// test/e2e/accueil-debut.spec.js — l'accueil tant que rien n'est commencé (UXD-91)
// ------------------------------------------------------------
// La première page qu'on voit de l'application : elle doit montrer des œuvres
// et mener quelque part, pas aligner des zéros autour d'un vide.
// ============================================================
'use strict';

const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');

test.use({ serviceWorkers: 'block', locale: 'fr-FR', timezoneId: 'Europe/Paris', reducedMotion: 'reduce' });

const GENRES = ['Action', 'Aventure', 'Comédie', 'Romance', 'Fantasy', 'Drame', 'Tranche de vie', 'Surnaturel', 'Mystère', 'Horreur', 'Sport', 'Historique', 'Isekai'];

/** Un compte qui n'a rien ouvert ; `favoris` : ce qu'il a déjà rangé dans sa bibliothèque. */
async function ouvrir(page, { favoris = [], populaires = null, theme = 'light', avant = null } = {}) {
    await figer(page, theme);
    const json = (motif, corps) => page.route(motif, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: corps }) : r.fulfill({ json: {} })));
    await json(/\/api\/me\/favorites(\?|$)/, favoris);
    await json(/\/api\/me\/progress(\?|$)/, {});
    await json(/\/api\/me\/stats(\?|$)/, { totals: { chapters_read: 0 } });
    await json(/mangas\/tags/, GENRES.map((name) => ({ id: name, name, group: 'genre' })));
    if (populaires) await json(/mangas\/popular/, { results: populaires });
    await avant?.();
    await page.goto('/accueil.html');
    await expect(page.locator('.db-une')).toBeVisible();
}

test('un compte neuf voit des couvertures, un champ et trois façons de commencer', async ({ page }) => {
    await ouvrir(page);
    await expect(page.getByRole('heading', { name: 'Par où commencer ?' })).toBeVisible();
    await expect(page.locator('.ev-carte')).toHaveCount(5);
    await expect(page.locator('.chemin')).toHaveCount(3);
    await expect(page.locator('#homeStats')).toBeEmpty();
    await expect(page.locator('#dbGenres .signe-genre')).toHaveCount(12);
    // Le champ mène à la recherche, avec ce qu'on a tapé.
    await page.getByLabel('Chercher une série').fill('lune');
    await page.getByRole('button', { name: 'Chercher', exact: true }).click();
    await expect(page).toHaveURL(/recherche\.html\?q=lune/);
});

test('au téléphone, les douze genres deviennent huit et rien ne dépasse', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await ouvrir(page);
    await expect(page.locator('#dbGenres li:visible')).toHaveCount(8);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const [champ, carte] = await Promise.all(['.db-champ', '.db-une'].map((s) => page.locator(s).boundingBox()));
    expect(champ.width).toBeGreaterThan(carte.width - 40);
});

test('une bibliothèque déjà remplie invite à l’ouvrir, avec ses propres couvertures', async ({ page }) => {
    const favoris = [0, 1, 2, 3].map((i) => ({ mangaId: `mien-${i}`, title: `Série ${i}`, cover: `https://couvertures.invalid/${i}.jpg`, source: 'weebcentral', status: 'planned' }));
    await ouvrir(page, { favoris });
    await expect(page.getByRole('heading', { name: 'Ta bibliothèque t’attend' })).toBeVisible();
    await expect(page.locator('.db-texte')).toContainText('4 séries à ouvrir');
    await expect(page.locator('.ev-carte')).toHaveCount(3);
    await expect(page.locator('.chemin')).toHaveCount(0);
    await page.getByRole('link', { name: 'Ouvrir ma bibliothèque' }).click();
    await expect(page).toHaveURL(/bibliotheque\.html/);
});

test('sans aucune couverture à montrer, l’éventail tient des œuvres anciennes', async ({ page }) => {
    await ouvrir(page, { populaires: [] });
    await expect(page.locator('.ev-carte')).toHaveCount(5);
    await expect(page.locator('.ev-carte img').nth(2)).toHaveAttribute('src', /scenes\/vague\.webp/);
});

test('une source lente laisse d’abord les œuvres, puis ses propres couvertures', async ({ page }) => {
    let repondre;
    const attente = new Promise((ok) => { repondre = ok; });
    await ouvrir(page, { avant: () => page.route(/mangas\/popular/, async (r) => { await attente; r.fulfill({ json: { results: [0, 1, 2, 3, 4].map((i) => ({ id: `s-${i}`, title: `Série ${i}`, cover: `/assets/img/exemples/${['sabre', 'montagne', 'barque', 'fenetre', 'orchidee'][i]}.svg` })) } }); }) });
    await expect(page.locator('.ev-carte img[src*="scenes/vague"]')).toHaveCount(1);
    repondre();
    await expect(page.locator('.ev-carte img[src*="exemples/barque"]')).toHaveCount(1);
    // À la visite suivante, ces couvertures reviennent tout de suite, source muette ou non.
    await page.unroute(/mangas\/popular/);
    await page.route(/mangas\/popular/, () => {});
    await page.reload();
    await expect(page.locator('.ev-carte img[src*="exemples/barque"]')).toHaveCount(1);
    await expect(page.locator('.ev-carte img[src*="scenes/"]')).toHaveCount(0);
});

test('des couvertures qui ne se chargent pas ne remplacent pas les œuvres', async ({ page }) => {
    await ouvrir(page, { populaires: [0, 1, 2, 3, 4].map((i) => ({ id: `s-${i}`, title: `Série ${i}`, cover: `/assets/img/absente-${i}.jpg` })) });
    await expect(page.locator('.ev-carte img').nth(2)).toHaveAttribute('src', /scenes\/vague\.webp/);
    await page.waitForTimeout(1200);
    await expect(page.locator('.ev-carte img[src*="scenes/"]')).toHaveCount(5);
});

for (const theme of ['light', 'dark', 'contrast']) test(`rien de bloquant pour l’accessibilité, thème ${theme}`, async ({ page }) => {
    await ouvrir(page, { theme });
    await expect(page.locator('#dbGenres')).toBeVisible();
    const { nombre, rapport } = await bloquantes(page);
    expect(nombre, rapport).toBe(0);
});
