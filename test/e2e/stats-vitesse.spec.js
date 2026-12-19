// STA-06 : le bloc « Vitesse de lecture » des statistiques. La réponse du
// hub est simulée (le calcul est éprouvé côté serveur) : rien n'est écrit.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('vitesse de lecture : le rythme, le temps pour rattraper, série par série', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await passerPremierLancement(page, { consentement: true });
    await page.route('**/api/me/stats/vitesse', (r) => r.fulfill({ json: {
        fenetre: 90, secondesParChapitre: 300, jours: 14, chapitres: 96, secondes: 28800,
        rattrapage: { chapitres: 45, secondes: 13500, nombre: 2, series: [
            { mangaId: 'sv-1', source: 'mangadex', titre: 'Une très longue série au titre qui n’en finit pas', nonLus: 40, secondes: 12000 },
            { mangaId: 'sv-2', source: 'mangadex', titre: 'Courte', nonLus: 5, secondes: 1500 },
        ] },
    } }));
    await page.goto('/stats.html');
    const bloc = page.locator('#stVitesse');
    await expect(bloc).toBeVisible();
    await expect(bloc.locator('#svVitesse')).toHaveText('En moyenne, 5 min par chapitre, mesuré sur 14 jours de lecture (96 chapitres).');
    await expect(bloc.locator('#svRattrapage')).toHaveText('Pour tout rattraper : environ 3 h 45 (45 chapitres non lus dans 2 séries).');
    const lignes = bloc.locator('.sv-liste li');
    await expect(lignes.nth(0).locator('span')).toHaveText('Il te reste 3 h 20');
    await expect(lignes.nth(1).locator('a')).toHaveAttribute('href', 'serie.html?id=sv-2&source=mangadex');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // Masquable comme les autres blocs.
    await page.locator('#stBlocs').click();
    await page.locator('.sb-liste input[value="vitesse"]').uncheck();
    await expect(bloc).toHaveClass(/st-bloc-masque/);
    await page.getByRole('button', { name: 'Tout afficher' }).click();
    await expect(bloc).not.toHaveClass(/st-bloc-masque/);
});

test('vitesse de lecture : sans mesure, le bloc le dit', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route('**/api/me/stats/vitesse', (r) => r.fulfill({ json: {
        fenetre: 90, secondesParChapitre: null, jours: 1, chapitres: 2, secondes: 300,
        rattrapage: { chapitres: 0, secondes: null, nombre: 0, series: [] },
    } }));
    await page.goto('/stats.html');
    await expect(page.locator('#svVitesse')).toContainText('Pas encore assez de lectures mesurées');
    await expect(page.locator('#svRattrapage')).toHaveText('Tu es à jour sur toutes tes séries en cours.');
    await expect(page.locator('.sv-liste')).toHaveCount(0);
});
