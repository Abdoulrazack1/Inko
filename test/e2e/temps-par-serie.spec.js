// STA-03 : le temps de lecture par série, source, genre et auteur, dans
// un tableau. Les mesures sont simulées : rien n'est écrit.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('le tableau change de regroupement, et le choix est retenu', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/me\/settings$/, (r) => (r.request().method() === 'PUT' ? r.fulfill({ json: { ok: true } }) : r.continue()));
    await page.route(/\/me\/stats\/temps-series$/, (r) => r.fulfill({ json: { total: 5400, series: [
        { mangaId: 'tp1', source: 'mangadex', titre: 'Première série', auteur: 'Autrice A', secondes: 3600, dernier: '2026-12-19' },
        { mangaId: 'tp2', source: 'mangadex', titre: 'Deuxième série', auteur: 'Autrice A', secondes: 1200, dernier: '2026-12-18' },
        { mangaId: 'tp3', source: 'weebcentral', titre: 'Troisième série', auteur: null, secondes: 600, dernier: '2026-12-17' },
    ] } }));
    await page.addInitScript(() => localStorage.setItem('inko_tags_series', JSON.stringify({ 'mangadex|tp1': ['Aventure'], 'mangadex|tp2': ['Aventure', 'Drame'] })));
    // Une fiche ouverte sur l'appareil donne son auteur ; la correction de la personne passe devant.
    await page.addInitScript(() => localStorage.setItem('inko_auteurs_series', JSON.stringify({ 'mangadex|tp2': 'Quelqu’un d’autre', 'weebcentral|tp3': 'Auteur B' })));
    await page.goto('/stats.html');
    const bloc = page.locator('#stTemps');
    await expect(bloc).toBeVisible();
    const table = bloc.getByRole('table');
    await expect(table.locator('caption')).toHaveText('Temps de lecture par série');
    await expect(table.getByRole('rowheader')).toHaveText(['Première série', 'Deuxième série', 'Troisième série']);
    await expect(table.getByRole('row').nth(1)).toContainText('67 %');

    await bloc.getByRole('button', { name: 'Auteur' }).click();
    await expect(table.getByRole('rowheader')).toHaveText(['Autrice A', 'Auteur B']);
    await expect(bloc.getByRole('button', { name: 'Auteur' })).toHaveAttribute('aria-pressed', 'true');

    await bloc.getByRole('button', { name: 'Genre' }).click();
    await expect(table.getByRole('rowheader')).toHaveText(['Aventure', 'Drame', 'Genre inconnu']);
    await expect(bloc.locator('.stt-note')).toContainText('compte dans chacun');

    await page.reload();
    await expect(page.locator('#stTemps').getByRole('button', { name: 'Genre' })).toHaveAttribute('aria-pressed', 'true');
});
