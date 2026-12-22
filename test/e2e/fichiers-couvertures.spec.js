'use strict';
// UXD-66 : « Mes fichiers » en couvertures, les séries comme des dossiers.
// La liste est simulée ; rien n'est écrit sur le hub.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const fichier = (id, title, type, o = {}) => ({ id, title, type, size: 1572864, cover: null, createdAt: `2026-11-${10 + id}T10:00:00Z`, meta: {}, ...o });
const FICHIERS = [
    fichier(1, 'Le Comte de Monte-Cristo', 'epub', { meta: { auteurs: ['Alexandre Dumas'] } }),
    fichier(2, 'Berserk T. 2', 'cbz'), fichier(3, 'Berserk T. 1', 'cbz'), fichier(4, 'Berserk T. 3', 'cbz'),
    fichier(5, 'Un <b>guide</b>', 'pdf'),
];
async function ouvrir(page, items) {
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript(() => localStorage.setItem('inko_lr_progress_v1', JSON.stringify({
        1: { mode: 'epub', chapter: 1, total: 4, pct: 0, at: Date.parse('2026-12-01') }, 3: { mode: 'page', page: 99, total: 100, at: 1 },
    })));
    await page.route(/\/api\/library\/local(\?|$)/, (r) => r.fulfill({ json: { items, quota: { utilise: 1.8e9, total: 2147483648, maxFichier: 3e8 } } }));
    await page.goto('/import.html');
}

for (const [nom, width, height] of /** @type {[string, number, number][]} */ ([['bureau', 1280, 900], ['téléphone', 390, 844]])) {
    test(`mes fichiers en couvertures, une série s’ouvre et se referme : ${nom}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await ouvrir(page, FICHIERS);
        const cartes = page.locator('.im-item');
        // Le dernier lu d'abord, la série en une carte.
        await expect(cartes.locator('.im-title')).toHaveText(['Le Comte de Monte-Cristo', 'Un <b>guide</b>', 'Berserk']);
        await expect(cartes.first().locator('.im-sub')).toHaveText('25 % lu · EPUB');
        await expect(cartes.last().locator('.im-sub')).toHaveText('3 tomes · 1 lu');
        await expect(page.locator('#imQuotaTxt')).toHaveText('1,68 Go sur 2 Go');
        const r = await cartes.first().locator('.im-cover').boundingBox();
        expect(Math.abs((r?.width || 0) / (r?.height || 1) - 2 / 3)).toBeLessThan(0.01);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

        await page.getByRole('link', { name: 'Berserk', exact: true }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Berserk' })).toBeVisible();
        await expect(cartes.locator('.im-title')).toHaveText(['Tome 1', 'Tome 2', 'Tome 3']);
        await expect(cartes.first().locator('.im-sub')).toHaveText('Lu · CBZ');
        await expect(cartes.first().getByRole('link', { name: 'Tome 1' })).toHaveAttribute('href', 'localreader.html?id=3&type=cbz');
        await page.goBack();
        await expect(cartes).toHaveCount(3);
        await expect(page.getByRole('heading', { level: 1, name: 'Mes fichiers' })).toBeAttached();
    });
}

test('un fichier déposé n’importe où sur la page est pris, et la file se masque une fois finie', async ({ page }) => {
    await page.route('**/api/library/import/local', (r) => r.fulfill({ json: { id: 9, type: 'pdf' } }));
    await ouvrir(page, []);
    // Rien encore : la zone d'ajout prend la place.
    await expect(page.locator('.im-drop.vide')).toBeVisible();
    await expect(page.locator('.im-tete')).toHaveCount(0);
    const annule = await page.evaluate(() => {
        const d = new DataTransfer(); d.items.add(new File(['%PDF-1.4'], 'essai.pdf'));
        const e = new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true });
        document.querySelector('footer').dispatchEvent(e);
        return e.defaultPrevented;
    });
    expect(annule, 'le navigateur ne quitte pas la page').toBe(true);
    await expect(page.locator('.im-q-item.ok')).toContainText('essai.pdf');
    await page.getByRole('button', { name: 'Masquer' }).click();
    await expect(page.locator('#imQueue')).toBeHidden();
});

test('au-delà de douze fichiers, on cherche par titre ou auteur', async ({ page }) => {
    await ouvrir(page, [...FICHIERS, ...Array.from({ length: 9 }, (_, i) => fichier(6 + i, `Livre ${'ABCDEFGHI'[i]}`, 'epub'))]);
    await page.getByRole('searchbox', { name: 'Chercher dans mes fichiers' }).fill('dumas');
    await expect(page.locator('.im-title')).toHaveText(['Le Comte de Monte-Cristo']);
    await page.getByRole('searchbox', { name: 'Chercher dans mes fichiers' }).fill('zzz');
    await expect(page.getByText('Aucun fichier ne correspond.')).toBeVisible();
});
