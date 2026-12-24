'use strict';
// UXD-66 : « Mes fichiers » en couvertures, les séries comme des dossiers.
// La liste est simulée ; rien n'est écrit sur le hub.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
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
        const d = new DataTransfer(); d.items.add(new File(['%PDF-1.4\n1 0 obj << >> endobj'], 'essai.pdf'));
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

const CINQ = [fichier(1, 'Le Comte de Monte-Cristo', 'epub', { meta: { auteurs: ['Alexandre Dumas'] } }), fichier(2, 'Berserk T. 2', 'cbz'), fichier(3, 'Berserk T. 1', 'cbz')];
test('reprendre : le dernier livre ouvert, sinon le tome suivant', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await ouvrir(page, FICHIERS);
    const reprise = page.getByRole('region', { name: 'Reprendre la lecture' });
    await expect(reprise.getByRole('heading')).toHaveText('Le Comte de Monte-Cristo');
    await expect(reprise.locator('p')).toHaveText('Alexandre Dumas · 25 % lu');
    await expect(reprise.getByRole('link', { name: 'Continuer la lecture' })).toHaveAttribute('href', 'localreader.html?id=1&type=epub');
    // L'ajout reste à côté, sans disputer le bouton principal.
    await expect(page.locator('#imChoisir')).toHaveClass(/btn-secondary/);
    // Le livre fini laisse la place au tome suivant.
    await ouvrir(page, CINQ.map((f) => (f.id === 1 ? { ...f, id: 11 } : f)));
    await expect(reprise.getByRole('heading')).toHaveText('Berserk');
    await expect(reprise.locator('p')).toHaveText('Tome 2 · À commencer');
    await expect(reprise.getByRole('link', { name: 'Commencer' })).toHaveAttribute('href', 'localreader.html?id=2&type=cbz');
});

test('page vide : le rayon, un seul grand bouton, trois autres chemins', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await ouvrir(page, []);
    await expect(page.locator('.im-rayon li:visible')).toHaveCount(10);
    await expect(page.locator('main .btn-primary:visible')).toHaveCount(1);
    await expect(page.locator('.im-chemins a')).toHaveCount(3);
    await expect(page.locator('.im-reprise')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const { nombre, rapport } = await bloquantes(page);
    expect(nombre, rapport).toBe(0);
});

test('un fichier survole la page : elle dit qu’on peut lâcher', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await ouvrir(page, FICHIERS);
    const survol = (type) => page.evaluate((t) => {
        const d = new DataTransfer(); d.items.add(new File(['x'], 'essai.pdf'));
        document.querySelector('footer').dispatchEvent(new DragEvent(t, { dataTransfer: d, bubbles: true, cancelable: true }));
    }, type);
    // Un vrai survol répète « dragover » sans arrêt : le premier peut précéder l'écouteur.
    await expect(async () => {
        await survol('dragover');
        await expect(page.locator('.im-voile')).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 10000 });
    await survol('dragleave');
    await expect(page.locator('.im-voile')).toBeHidden();
});
