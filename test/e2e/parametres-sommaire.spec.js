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

test('grand écran : le titre est celui de la rubrique ; le thème se choisit sur son aperçu', async ({ page }) => {
    await ouvrir(page, 1440, 900);
    const titre = page.getByRole('heading', { level: 1 });
    await expect(titre).toHaveText('Compte et sécurité');
    await sommaire(page).getByRole('link', { name: 'Lecture et apparence' }).click();
    await expect(titre).toHaveText('Lecture et apparence');
    // L'affiche suit la rubrique : son signe, et ce qu'on y règle.
    await expect(page.locator('.set-head')).toHaveAttribute('data-signe', '読');
    await expect(page.locator('#setQuoi')).toHaveText('Thème, sens de lecture, raccourcis, gestes');
    const theme = page.getByRole('group', { name: 'Thème' });
    await expect(theme.getByRole('button')).toHaveText(['Sombre', 'AMOLED', 'Clair', 'Contraste', 'Auto']);
    await expect(theme.getByRole('button', { name: 'Clair' })).toHaveAttribute('aria-pressed', 'true');
    // L'aperçu montre le vrai fond de chaque thème : celui que la page prend en le choisissant.
    for (const [nom, cle] of [['AMOLED', 'amoled'], ['Sombre', 'dark'], ['Contraste', 'contrast'], ['Clair', 'light']]) {
        const bouton = theme.getByRole('button', { name: nom });
        await bouton.click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', cle);
        await expect(bouton).toHaveAttribute('aria-pressed', 'true');
        const [apercu, reel] = await bouton.evaluate((b) => {
            const en = (couleur) => { const d = document.createElement('i'); d.style.color = couleur; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; };
            return [en(getComputedStyle(b.querySelector('.th-apercu')).getPropertyValue('--th-fond')), en(getComputedStyle(document.documentElement).getPropertyValue('--bg'))];
        });
        expect(apercu, nom).toBe(reel);
    }
    await page.locator('#setSearch').fill('musique');
    await expect(titre).toHaveText('Résultats');
    await expect(page.locator('#setQuoi')).toBeHidden();
});

test('les touches : dépliées au PC, à la demande au téléphone, et la recherche les ouvre', async ({ page }) => {
    await ouvrir(page, 390, 844);
    await sommaire(page).getByRole('link', { name: 'Lecture et apparence' }).click();
    const touche = page.getByRole('button', { name: 'Modifier le raccourci Reprendre la lecture' });
    await expect(touche).toBeHidden();
    await page.getByText('Voir toutes les touches').click();
    await expect(touche).toBeVisible();
    await page.goto('/parametres.html');
    await page.locator('#setSearch').fill('reprendre la lecture');
    await expect(touche).toBeVisible();
    await ouvrir(page, 1440, 900);
    await sommaire(page).getByRole('link', { name: 'Lecture et apparence' }).click();
    await expect(touche).toBeVisible();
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

test('le réglage du verrou est là même quand verrou.js arrive en dernier', async ({ page }) => {
    await page.route(/\/assets\/js\/verrou\.js/, async (r) => { await new Promise((ok) => { setTimeout(ok, 800); }); return r.continue(); });
    await ouvrir(page, 1440, 900);
    await expect(page.locator('#verrouActions').getByRole('button', { name: 'Choisir un code' })).toBeVisible();
});
