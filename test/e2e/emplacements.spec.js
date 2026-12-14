// HUB-07 : la carte « Où sont mes données ».
'use strict';
const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: 'block', viewport: { width: 375, height: 800 } });

test('les dossiers se lisent, s’ouvrent par leur nom, et rien ne dépasse au téléphone', async ({ page }) => {
    let ouvert = null;
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    await page.route('**/api/app/emplacements', (r) => r.fulfill({ json: { ouvrable: true, dossiers: [
        { cle: 'base', chemin: 'C:\\Users\\ines\\AppData\\Roaming\\Inko\\db', existe: true },
        { cle: 'sauvegardes', chemin: 'C:\\Users\\ines\\AppData\\Roaming\\Inko\\backups', existe: true },
        { cle: 'imports', chemin: 'C:\\Users\\ines\\AppData\\Roaming\\Inko\\uploads', existe: false },
    ] } }));
    await page.route('**/api/app/emplacements/*/ouvrir', (r) => { ouvert = new URL(r.request().url()).pathname; return r.fulfill({ json: { ok: true } }); });
    await page.goto('/parametres.html');
    const lignes = page.locator('#emplacementsListe .emplacement');
    await expect(lignes).toHaveCount(3, { timeout: 20000 });
    await expect(lignes.nth(0)).toContainText('Arrête Inko avant de copier');
    await expect(lignes.nth(2)).toContainText('Pas encore créé');
    await expect(lignes.nth(2).locator('[data-ouvrir]')).toHaveCount(0);
    await lignes.nth(1).locator('[data-ouvrir]').click();
    await expect.poll(() => ouvert).toBe('/api/app/emplacements/sauvegardes/ouvrir');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.INKO_CAPTURE) await page.locator('#emplacementsCard').screenshot({ path: process.env.INKO_CAPTURE });
});

test('sur le vrai serveur : la carte s’affiche, sans « Ouvrir » hors de l’application', async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    await page.goto('/parametres.html');
    await expect(page.locator('#emplacementsListe .emplacement').first()).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#emplacementsListe [data-ouvrir]')).toHaveCount(0);
});
