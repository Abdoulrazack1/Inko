// Le sommaire des réglages : il mène à chaque carte, suit le défilement et la recherche.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR', reducedMotion: 'reduce' });

async function ouvrir(page, width, height) {
    await page.setViewportSize({ width, height });
    await figer(page, 'light');
    await page.goto('/parametres.html', { waitUntil: 'load' });
}
const sommaire = (page) => page.getByRole('navigation', { name: 'Rubriques des paramètres' });
const haut = async (page, titre) => /** @type {any} */ (await page.getByRole('heading', { level: 2, name: titre, exact: true }).boundingBox()).y;

test('grand écran : le thème courant se déplie, un clic mène à la carte', async ({ page }) => {
    await ouvrir(page, 1440, 900);
    await expect(sommaire(page).getByRole('link', { name: 'Apparence', exact: true })).toBeHidden();
    await sommaire(page).getByRole('link', { name: 'Lecture et apparence' }).click();
    const lien = sommaire(page).getByRole('link', { name: 'Apparence', exact: true });
    await lien.click();
    await expect(lien).toHaveAttribute('aria-current', 'location');
    await expect.poll(() => haut(page, 'Apparence')).toBeLessThan(200);
    expect(await haut(page, 'Apparence')).toBeGreaterThan(58);
    // Le sommaire reste à l'écran après le défilement.
    await expect(lien).toBeInViewport();
});

test('téléphone : la rangée des thèmes reste sous l’en-tête', async ({ page }) => {
    await ouvrir(page, 390, 844);
    await sommaire(page).getByRole('link', { name: 'Données' }).click();
    await expect.poll(() => haut(page, 'Données')).toBeLessThan(220);
    expect(await haut(page, 'Données')).toBeGreaterThan(108);
    await expect(sommaire(page).getByRole('link', { name: 'Données' })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('la recherche resserre le sommaire, aucune carte masquée n’y figure', async ({ page }) => {
    await ouvrir(page, 390, 844);
    await expect(sommaire(page).getByRole('link', { name: 'Contenu' })).toBeVisible();
    await page.locator('#setSearch').fill('musique');
    await expect(sommaire(page).getByRole('link', { name: 'Contenu' })).toHaveCount(0);
    await expect(sommaire(page).getByRole('link', { name: 'Lecture et apparence' })).toBeVisible();
    await page.locator('#setSearch').fill('');
    await expect(sommaire(page).getByRole('link', { name: 'Contenu' })).toBeVisible();
    const fautes = await page.evaluate(() => [...document.querySelectorAll('#setSommaire a')]
        .filter((a) => !/** @type {any} */ (document.getElementById(/** @type {any} */ (a).hash.slice(1)))?.offsetParent).map((a) => a.textContent));
    expect(fautes).toEqual([]);
});
