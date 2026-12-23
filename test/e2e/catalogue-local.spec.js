// FEA-10 : la liste des titres de Gutenberg, prise et effacée depuis la page
// Sources. Les réponses du hub sont simulées : aucun téléchargement ici.
'use strict';
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

test.use({ serviceWorkers: 'block' });

test('la liste des titres se télécharge, s’affiche et se supprime', async ({ page }) => {
    let etat = { present: false };
    const recus = [];
    await page.route('**/api/**/catalogue-local', (r) => {
        const m = r.request().method();
        recus.push(m);
        if (m === 'POST') etat = { present: true, date: '2026-12-12T10:00:00Z', titres: 75123, octets: 1 };
        if (m === 'DELETE') etat = { present: false };
        return r.fulfill({ json: etat });
    });
    await passerPremierLancement(page);
    await page.goto('/sources.html');
    await page.locator('.source-card [data-fiche="gutenberg"]').click();
    const carte = page.locator('#catalogueLocal');
    await expect(carte).toContainText('Garder la liste des titres ici', { timeout: 20000 });
    await carte.getByRole('button', { name: /Télécharger la liste/ }).click();
    await expect(carte).toContainText(/75.123 titres cherchables hors ligne/);
    await carte.scrollIntoViewIfNeeded();
    await page.screenshot({ path: process.env.CAPTURE || test.info().outputPath('catalogue.png') });
    await carte.getByRole('button', { name: 'Supprimer' }).click();
    await expect(carte).toContainText('Garder la liste des titres ici');
    expect(recus).toEqual(['GET', 'POST', 'GET', 'DELETE', 'GET']);
});
