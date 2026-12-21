// SAU-08 : « Revenir à ce jour » dit ce qui part et ce qui revient, puis le fait. Tout est simulé.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('revenir à la bibliothèque d’un jour précis', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const envois = [];
    let ancienne = false;
    await page.route(/\/me\/backups$/, (r) => r.fulfill({ json: { encrypted: false, directory: '/tmp/s', retard: false, items: [
        { file: 'inko-backup-2026-12-12.json', size: 40960, at: '2026-12-12T03:00:00.000Z', encrypted: false, avant: null, verification: null }] } }));
    await page.route(/\/me\/backups\/[^/]+\/preview$/, (r) => r.fulfill({ json: {
        createdAt: '2026-12-12T03:00:00.000Z', accounts: 1, mine: { favorites: 2, progress: 0, readChapters: 0, ratings: 0, lists: 0 },
        actuel: { favorites: 2, readChapters: 0 }, retour: { favorites: 1, readChapters: 0, apercu: ['Bêta'] },
        depart: ancienne ? null : { favorites: 1, modifiees: 2, apercu: ['Gamma'] } } }));
    await page.route(/\/me\/backups\/[^/]+\/revenir$/, (r) => { envois.push(r.request().url()); return r.fulfill({ json: { ok: true, rendu: {}, sauvegarde: 'x' } }); });

    await page.goto('/parametres.html#backupCard');
    const bouton = page.locator('#backupList [data-bk-revenir]');
    await bouton.click();
    const boite = page.getByRole('dialog').last();
    await expect(boite).toContainText('1 série(s) reviendraient : « Bêta »');
    await expect(boite).toContainText('1 série(s) ajoutée(s) depuis partiront : « Gamma »');
    await expect(boite).toContainText('2 série(s) retrouveront leur statut');
    if (process.env.INKO_CAPTURE) { await page.waitForTimeout(400); await page.screenshot({ path: process.env.INKO_CAPTURE }); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await boite.getByRole('button', { name: 'Annuler' }).click();
    expect(envois).toEqual([]);

    await bouton.click();
    await page.getByRole('dialog').last().getByRole('button', { name: 'Revenir à ce jour' }).click();
    await expect.poll(() => envois.length).toBe(1);
    expect(envois[0]).toContain('/inko-backup-2026-12-12.json/revenir');
    await expect(page.locator('.toast').last()).toContainText('revenue à ce jour');

    ancienne = true;
    await bouton.click();
    await expect(page.locator('.toast').filter({ hasText: 'trop ancienne' })).toBeVisible();
    expect(envois.length).toBe(1);
});
