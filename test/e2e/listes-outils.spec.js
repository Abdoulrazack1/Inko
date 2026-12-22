// PAGE-06 : dupliquer et fusionner ses listes, avec le vrai serveur et la vraie base.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('dupliquer, fusionner, retrouver les listes après rechargement', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/collections.html');
    await page.evaluate(async () => {
        for (const [n, titres] of [['Fusion A', ['x1', 'x2']], ['Fusion B', ['x2', 'x3']]]) {
            const l = await window.API.me.createList({ name: n });
            for (const id of titres) await window.API.me.addToList(l.id, id, { source: 'mangadex', title: 'Titre ' + id });
        }
    });
    await page.reload();
    const carte = (nom) => page.locator('.list-card', { has: page.getByText(nom, { exact: true }) });
    await carte('Fusion A').locator('.df-plus').click();
    await page.getByRole('menuitem', { name: 'Dupliquer' }).click();
    await expect(carte('Fusion A (copie)').locator('.list-card-faits')).toContainText('2 séries');
    await page.locator('#btnFusionner').click();
    const boite = page.locator('.mh-modal');
    await boite.getByText(/^Fusion A \(2\)$/).click();
    await boite.getByText(/^Fusion B \(2\)$/).click();
    await page.locator('#fusionNom').fill('Réunies');
    await boite.locator('[type=submit]').click();
    await expect(carte('Réunies').locator('.list-card-faits')).toContainText('3 séries');
    await expect(carte('Réunies').locator('.ls-couv')).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.evaluate(async () => { for (const l of await window.API.me.lists()) if (/^(Fusion|Réunies)/.test(l.name)) await window.API.me.deleteList(l.id); });
});
