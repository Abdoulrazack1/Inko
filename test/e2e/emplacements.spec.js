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
    await page.route('**/api/app/emplacements/chiffrement', (r) => r.fulfill({ json: { etat: 'non', ou: ['C:'], reglable: true } }));   // CNF-09
    await page.route('**/api/app/emplacements/*/ouvrir', (r) => { ouvert = new URL(r.request().url()).pathname; return r.fulfill({ json: { ok: true } }); });
    await page.goto('/parametres.html#donnees');
    const lignes = page.locator('#emplacementsListe .emplacement');
    await expect(lignes).toHaveCount(4, { timeout: 20000 });
    await expect(lignes.nth(0)).toContainText('Arrête Inko avant de copier');
    await expect(lignes.nth(2)).toContainText('Pas encore créé');
    await expect(lignes.nth(2).locator('[data-ouvrir]')).toHaveCount(0);
    await lignes.nth(1).locator('[data-ouvrir]').click();
    await expect.poll(() => ouvert).toBe('/api/app/emplacements/sauvegardes/ouvrir');
    await expect(lignes.nth(3)).toContainText('n’est pas chiffré');
    await lignes.nth(3).getByRole('button', { name: 'Ouvrir le réglage' }).click();
    await expect.poll(() => ouvert).toBe('/api/app/emplacements/chiffrement/ouvrir');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.INKO_CAPTURE) await page.locator('#emplacementsCard').screenshot({ path: process.env.INKO_CAPTURE });
});

test('sur le vrai serveur : la carte s’affiche, sans « Ouvrir » hors de l’application', async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    await page.goto('/parametres.html#donnees');
    await expect(page.locator('#emplacementsListe .emplacement').first()).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#emplacementsListe [data-ouvrir]')).toHaveCount(0);
});

test('HUB-08 : la place libre sous chaque dossier, et l’alerte quand le disque est presque plein', async ({ page }) => {
    const GO = 1024 ** 3;
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    await page.route('**/api/app/emplacements', (r) => r.fulfill({ json: { ouvrable: false, seuil: { go: 2, pourcent: 5 }, dossiers: [
        { cle: 'sauvegardes', chemin: '/srv/inko/backups', existe: true, libre: 1.5 * GO, total: 64 * GO, alerte: true },
        { cle: 'imports', chemin: '/mnt/nas/uploads', existe: true, libre: 812 * GO, total: 2000 * GO, alerte: false },
    ] } }));
    await page.goto('/parametres.html#donnees');
    const carte = page.locator('#emplacementsCard');
    await expect(carte.locator('.emplacement-alerte')).toContainText('Le disque est presque plein : il reste 1,5 Go.', { timeout: 20000 });
    const places = carte.locator('.emplacement-place');
    await expect(places.nth(0)).toHaveText('1,5 Go libres sur 64 Go · presque plein');
    await expect(places.nth(0)).toHaveClass(/alerte/);
    await expect(places.nth(1)).toHaveText('812 Go libres sur 2 000 Go');
    await expect(places.nth(1).locator('[role="meter"]')).toHaveAttribute('aria-valuenow', '59');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
