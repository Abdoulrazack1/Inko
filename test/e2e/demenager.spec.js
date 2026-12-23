// SAU-07 : changer d'appareil — le fichier part d'ici, revient, et tout est vérifié.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });

test('départ puis arrivée : le fichier emporte le compte, et la vérification le confirme', async ({ page }) => {
    test.setTimeout(90000);
    page.setDefaultTimeout(15000);
    await passerPremierLancement(page, { consentement: true });
    // Paramètres mène à l'assistant.
    await page.goto('/parametres.html#donnees');
    await page.waitForFunction(() => window.API && window.API.me);
    await page.evaluate(() => window.API.me.addFavorite('demenagement-e2e', { source: 'mangadex', title: 'Valise', cover: '' }));
    await page.getByRole('link', { name: 'Déménager' }).click();
    await expect(page).toHaveURL(/demenager\.html$/);

    // Départ : l'inventaire, puis le fichier.
    await page.getByRole('button', { name: /Je pars d’ici/ }).click();
    await expect(page.locator('#dmBilanDepart')).toContainText('Séries suivies');
    await page.locator('#dmChiffrer').uncheck();
    const [telechargement] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Télécharger le fichier' }).click(),
    ]);
    expect(telechargement.suggestedFilename()).toMatch(/^inko-demenagement-\d{4}-\d{2}-\d{2}\.json$/);
    await expect(page.getByRole('heading', { name: 'Le fichier est prêt' })).toBeFocused();
    const chemin = await telechargement.path();
    const contenu = JSON.parse(fs.readFileSync(chemin, 'utf8'));
    expect(contenu.bilan.favorites).toBeGreaterThan(0);
    expect(contenu.sources).toContain('mangadex');

    // Arrivée, sur le même compte : rien ne se double, tout est là.
    await page.getByRole('button', { name: 'Terminer' }).click();
    await page.getByRole('button', { name: /J’arrive ici/ }).click();
    await page.locator('#dmFichier').setInputFiles(chemin);
    await expect(page.locator('#dmBilanFichier')).toContainText('Séries suivies');
    await page.getByRole('button', { name: 'Importer sur cet appareil' }).click();
    await expect(page.locator('#dmVerdict')).toContainText('Tout est arrivé.');
    await expect(page.locator('#dmVerifLignes tr', { hasText: 'Séries suivies' })).toContainText('Arrivé');
    await expect(page.getByRole('heading', { name: 'Vérification' })).toBeFocused();

    await page.evaluate(() => window.API.me.removeFavorite('demenagement-e2e'));
});

// UXD-100 : le départ et l'arrivée, deux portes ; puis une feuille par étape.
for (const largeur of [390, 1280]) {
    test(`le choix, le dépôt d’un fichier et la vérification tiennent dans l’écran (${largeur} px)`, async ({ page }) => {
        await page.setViewportSize({ width: largeur, height: 844 });
        await passerPremierLancement(page, { consentement: true });
        await page.goto('/demenager.html');
        const [a, b] = await page.locator('.dm-porte').evaluateAll((l) => l.map((e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top) }; }));
        if (largeur > 640) { expect(b.y).toBe(a.y); expect(b.x).toBeGreaterThan(a.x); } else { expect(b.x).toBe(a.x); expect(b.y).toBeGreaterThan(a.y); }
        await page.locator('#dmArriver').click();
        await expect(page.locator('#dmImporter')).toBeHidden();
        // Un fichier qui n'est pas d'Inko, déposé sur la zone : on le dit.
        const deposer = (texte) => page.locator('#dmChoisir').evaluate((e, t) => {
            const d = new DataTransfer(); d.items.add(new File([t], 'inko-demenagement.json', { type: 'application/json' }));
            e.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d }));
        }, texte);
        await deposer('{}');
        await expect(page.locator('#dmErreur')).toHaveText('Ce fichier n’est pas un fichier Inko.');
        await deposer(JSON.stringify({ tables: { favorites: [{ source: 'mangadex' }] }, bilan: { favorites: 1 }, user: { username: 'Lina' } }));
        await expect(page.locator('#dmErreur')).toBeHidden();
        await expect(page.locator('#dmBilanFichier li')).toHaveText(['1 Séries suivies']);
        await expect(page.locator('#dmImporter')).toBeInViewport({ ratio: 1 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
        const axe = await bloquantes(page);
        expect(axe.nombre, axe.rapport).toBe(0);
    });
}
