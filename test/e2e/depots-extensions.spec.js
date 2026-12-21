// SRC-02 : ajouter un dépôt d'extensions tiers depuis la page Sources.
// Le serveur est simulé : la vérification réelle (signature, clé retenue,
// empreintes) est éprouvée par server/test/depots-extensions.test.js.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('voir un dépôt et sa clé avant de lui faire confiance', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    let depots = [];
    const ajouts = [];
    const CLE = '1a2b 3c4d 5e6f 7a8b 9c0d 1e2f 3a4b 5c6d';
    await page.route('**/api/extensions/depots', (r) => {
        if (r.request().method() === 'GET') return r.fulfill({ json: { depots } });
        ajouts.push(r.request().postDataJSON());
        depots = [{ url: 'https://depot.exemple.test', nom: 'Dépôt de Lina', empreinteCle: CLE, ajouteLe: new Date().toISOString(), installees: [] }];
        return r.fulfill({ status: 201, json: { url: 'https://depot.exemple.test', nom: 'Dépôt de Lina', empreinteCle: CLE } });
    });
    await page.route('**/api/extensions/depots/apercu', (r) => {
        const { url } = r.request().postDataJSON();
        if (!url.startsWith('https://')) return r.fulfill({ status: 400, json: { error: 'Un dépôt doit être servi en https.' } });
        return r.fulfill({ json: { url: 'https://depot.exemple.test', nom: 'Dépôt de Lina', empreinteCle: CLE, dejaAjoute: false,
            extensions: [{ id: 'lina-scans', nom: 'Lina Scans', version: '1.0.0', type: 'manga', conflit: null }, { id: 'mangadex', nom: 'MangaDex', version: '9.0.0', type: 'manga', conflit: 'officielle' }] } });
    });
    await page.goto('/sources.html');
    const section = page.getByRole('region', { name: 'Dépôts d’extensions' });
    await expect(section).toBeVisible({ timeout: 20000 });
    await expect(section).toContainText('Aucun dépôt tiers');

    await section.getByRole('button', { name: 'Ajouter un dépôt' }).click();
    const feuille = page.getByRole('dialog', { name: 'Ajouter un dépôt' });
    // Sans aperçu, pas de confiance aveugle.
    await feuille.getByRole('button', { name: 'Faire confiance et ajouter' }).click();
    await expect(feuille.locator('.depot-erreur')).toContainText('Vois d’abord le dépôt');
    await feuille.getByLabel('Adresse du dépôt').fill('http://depot.exemple.test');
    await feuille.getByRole('button', { name: 'Voir le dépôt' }).click();
    await expect(feuille.locator('.depot-erreur')).toHaveText('Un dépôt doit être servi en https.');
    await feuille.getByLabel('Adresse du dépôt').fill('https://depot.exemple.test');
    await feuille.getByRole('button', { name: 'Voir le dépôt' }).click();
    await expect(feuille.locator('.depot-apercu')).toContainText(CLE);
    await expect(feuille.locator('.depot-apercu')).toContainText('même nom qu’une extension officielle : ignorée');
    await feuille.getByRole('button', { name: 'Faire confiance et ajouter' }).click();
    await expect(feuille).toHaveCount(0);
    expect(ajouts).toEqual([{ url: 'https://depot.exemple.test', empreinteCle: CLE }]);
    await expect(section.locator('.depot')).toContainText('Dépôt de Lina');
    await expect(section.locator('.depot')).toContainText(CLE);
});
