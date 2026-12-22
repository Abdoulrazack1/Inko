// DEC-05 : « Pas intéressé » et genres masqués, appliqués aux pages qui proposent.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const src = (id, name) => ({ id, name, type: 'manga', capabilities: ['search', 'popular'] });
const SERIES = [
    { id: 'mq-a', title: 'Aube', author: 'A', status: 'ongoing', tags: ['Action'], cover: '' },
    { id: 'mq-b', title: 'Brume', author: 'A', status: 'ongoing', tags: ['Action'], cover: '' },
    { id: 'mq-c', title: 'Cendre', author: 'A', status: 'ongoing', tags: ['Horreur'], cover: '' },
];

test.afterEach(async ({ page }) => {
    // Le compte de test sert aux autres fichiers : on n'y laisse rien de masqué.
    await page.evaluate(async () => {
        localStorage.removeItem('inko_masquage');
        try { await window.API?.me?.saveSettings({ masquage: { oeuvres: [], genres: [] } }); } catch (e) { /* hors compte */ }
    }).catch(() => {});
});

async function preparer(page) {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [src('mangadex', 'Une')] }));
    await page.route(/\/api\/(sources\/[^/]+\/)?mangas\/(search|popular)/, (r) => r.fulfill({ json: { total: 3, results: SERIES } }));
}

test('« Pas intéressé » retire la carte, s’annule, et se défait dans les réglages', async ({ page }) => {
    test.setTimeout(60000);
    await preparer(page);
    await page.goto('/catalogue.html');
    const grille = page.locator('#resultsGrid');
    await expect(grille).toContainText('Brume');

    const ouvrirMenu = async () => {
        await grille.locator('.manga-card', { hasText: 'Brume' }).click({ button: 'right' });
        await page.getByRole('menuitem', { name: 'Pas intéressé' }).click();
    };
    await ouvrirMenu();
    await expect(grille).not.toContainText('Brume');
    await page.locator('#mh-bandeau').getByRole('button', { name: 'Annuler' }).click();
    await expect(grille.locator('.manga-card .manga-card-title')).toHaveText(['Aube', 'Brume', 'Cendre']);

    await ouvrirMenu();
    await expect(grille).not.toContainText('Brume');
    await page.reload();
    await expect(grille).toContainText('Aube');
    await expect(grille).not.toContainText('Brume');

    await page.goto('/parametres.html#contenu');
    const carte = page.locator('#masquageCard');
    await expect(carte).toContainText('Brume');
    await carte.getByRole('button', { name: 'Rétablir' }).click();
    await expect(carte).toContainText('Aucune œuvre écartée');

    await page.goto('/catalogue.html');
    await expect(grille).toContainText('Brume');
});

test('un genre masqué depuis sa page disparaît ailleurs, pas de sa propre page', async ({ page }) => {
    test.setTimeout(60000);
    await preparer(page);
    await page.goto('/genre.html?nom=Horreur');
    const bouton = page.getByRole('button', { name: 'Masquer ce genre ailleurs' });
    await bouton.click();
    await expect(page.getByRole('button', { name: 'Ne plus masquer ce genre' })).toHaveAttribute('aria-pressed', 'true');
    // Sur la page du genre lui-même, on le voit toujours.
    await expect(page.locator('.ge-carte .se-title')).toHaveText(['Aube', 'Brume', 'Cendre']);

    await page.goto('/catalogue.html');
    const grille = page.locator('#resultsGrid');
    await expect(grille).toContainText('Aube');
    await expect(grille).not.toContainText('Cendre');

    await page.goto('/parametres.html#contenu');
    const carte = page.locator('#masquageCard');
    await expect(carte.locator('.masq-genres')).toContainText('Horreur');
    await carte.getByRole('button', { name: 'Ne plus masquer « Horreur »' }).click();
    await expect(carte).toContainText('Aucun genre masqué.');
    await carte.getByLabel('Masquer un genre').fill('Action');
    await carte.getByRole('button', { name: 'Masquer', exact: true }).click();
    await expect(carte.locator('.masq-genres')).toContainText('Action');

    await page.goto('/catalogue.html');
    await expect(grille).toContainText('Cendre');
    await expect(grille).not.toContainText('Aube');
});
