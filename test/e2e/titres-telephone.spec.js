// Au téléphone, la barre d'app nomme l'écran : le titre de la page ne le
// répète pas à l'œil, mais reste le titre de la page pour un lecteur d'écran.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', locale: 'fr-FR' });
const PAGES = ['parametres', 'stats', 'notes', 'downloads', 'collections', 'historique', 'notifications', 'suivi', 'sources', 'aide', 'doublons', 'import', 'versions', 'bibliotheque', 'catalogue', 'demenager'];

test('un seul titre visible au téléphone, deux repères sur PC', async ({ page }) => {
    test.setTimeout(90_000);
    await figer(page, 'light');
    for (const p of PAGES) {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(`/${p}.html`, { waitUntil: 'load' });
        await expect(page.locator('.appbar-titre'), p).toBeVisible();
        await expect(page.locator('.appbar-titre'), p).not.toBeEmpty();
        const titre = page.locator('main h1').first();
        expect((await titre.boundingBox()).width, p).toBeLessThanOrEqual(1);
        await expect(page.getByRole('heading', { level: 1 }).first(), p).not.toBeEmpty();
        await page.setViewportSize({ width: 1440, height: 900 });
        expect((await titre.boundingBox()).width, p).toBeGreaterThan(60);
    }
});

test('les pages secondaires reviennent par la barre du haut, sans lien « ← » en double', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await figer(page, 'light');
    await page.goto('/suivi.html', { waitUntil: 'load' });
    await expect(page.locator('main').getByRole('link', { name: '← Bibliothèque' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Retour', exact: true }).click();
    await expect(page).toHaveURL(/bibliotheque/);
});
