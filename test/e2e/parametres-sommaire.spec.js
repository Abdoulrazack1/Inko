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

test('grand écran : une rubrique à la fois, et la recherche regarde partout', async ({ page }) => {
    await ouvrir(page, 1440, 900);
    const carte = (titre) => page.getByRole('heading', { level: 2, name: titre, exact: true });
    await expect(carte('Compte')).toBeVisible();
    await expect(carte('Apparence')).toBeHidden();
    await sommaire(page).getByRole('link', { name: 'Lecture et apparence' }).click();
    await expect(carte('Apparence')).toBeVisible();
    await expect(carte('Compte')).toBeHidden();
    await page.locator('#setSearch').fill('sens de lecture');
    await expect(carte('Lecture')).toBeVisible();
    await page.locator('#setSearch').fill('foyer');
    await expect(carte('Foyer')).toBeVisible();
    // Choisir une rubrique referme la recherche.
    await sommaire(page).getByRole('link', { name: 'Compte et sécurité' }).click();
    await expect(page.locator('#setSearch')).toHaveValue('');
    await expect(carte('Compte')).toBeVisible();
});

test('téléphone : la liste d’abord, une rubrique par-dessus, le retour la referme', async ({ page }) => {
    await ouvrir(page, 390, 844);
    const barre = page.locator('.appbar-titre');
    await expect(page.locator('.set-card').filter({ visible: true })).toHaveCount(0);
    await sommaire(page).getByRole('link', { name: 'Lecture et apparence' }).click();
    await expect(sommaire(page)).toBeHidden();
    await expect(page.getByRole('heading', { level: 2, name: 'Apparence', exact: true })).toBeVisible();
    await expect(barre).toHaveText('Lecture et apparence');
    await page.evaluate(() => /** @type {any} */ (window).MH.navigation.revenir());
    await expect(sommaire(page)).toBeVisible();
    await expect(barre).toHaveText('Paramètres');
    await expect(page).toHaveURL(/parametres\.html$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('une adresse mène droit à sa rubrique, ou à sa carte', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await figer(page, 'light');
    await page.goto('/parametres.html#appareils');
    await expect(page.locator('#cardAppareils')).toBeVisible();
    await page.goto('/accueil.html');
    await page.goto('/parametres.html#cardComptes');
    await expect(page.locator('#cardComptes')).toBeInViewport();
    await expect(page.locator('#cardAppareils')).toBeHidden();
});

test('la recherche resserre le sommaire, aucune carte masquée n’y figure', async ({ page }) => {
    await ouvrir(page, 390, 844);
    await expect(sommaire(page).getByRole('link', { name: 'Contenu' })).toBeVisible();
    await page.locator('#setSearch').fill('musique');
    await expect(sommaire(page).getByRole('link', { name: 'Contenu' })).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name: 'Musique', exact: true })).toBeVisible();
    await page.locator('#setSearch').fill('');
    await expect(sommaire(page).getByRole('link', { name: 'Contenu' })).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    const fautes = await page.evaluate(() => [...document.querySelectorAll('#setSommaire a')]
        .filter((a) => !a.classList.contains('set-som-groupe') && !/** @type {any} */ (document.getElementById(/** @type {any} */ (a).hash.slice(1)))?.offsetParent).map((a) => a.textContent));
    expect(fautes).toEqual([]);
});
