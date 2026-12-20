// SAU-11 : chaque sauvegarde dit si elle a été relue et restaurée à blanc,
// et l'administrateur peut relancer la vérification. Tout est simulé.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('l’état de vérification de chaque sauvegarde, et une vérification à la demande', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    let verifiee = false;
    const items = () => [
        { file: 'inko-backup-2026-12-20.json', size: 40960, at: '2026-12-20T03:00:00.000Z', encrypted: false, avant: null,
            verification: verifiee ? { ok: false, le: '2026-12-20T12:00:00.000Z', comptes: 2, problemes: 1 } : { ok: true, le: '2026-12-20T03:01:00.000Z', comptes: 2, problemes: 0 } },
        { file: 'inko-backup-2026-12-19.json', size: 40960, at: '2026-12-19T03:00:00.000Z', encrypted: false, avant: null, verification: null },
    ];
    await page.route(/\/me\/backups$/, (r) => r.fulfill({ json: { encrypted: false, directory: '/tmp/sauvegardes', items: items(), retard: false } }));
    await page.route(/\/me\/backups\/[^/]+\/verifier$/, (r) => {
        verifiee = true;
        return r.fulfill({ json: { ok: false, fichier: 'inko-backup-2026-12-20.json', comptes: 2, lignes: 90,
            problemes: [{ compte: 'Lectrice', ecarts: [{ table: 'favorites', attendu: 12, relu: 11, refusees: 1 }] }] } });
    });
    await page.goto('/parametres.html#backupCard');
    const carte = page.locator('#backupCard');
    const lignes = carte.locator('[data-bk]');
    await expect(lignes).toHaveCount(2);
    await expect(lignes.nth(0).locator('.bk-verif')).toHaveClass(/ok/);
    await expect(lignes.nth(0)).toContainText('vérifiée');
    await expect(lignes.nth(1)).toContainText('pas encore vérifiée');

    const admin = await page.evaluate(() => window.API?.user?.role === 'admin');
    test.skip(!admin, 'le compte de test n’est pas administrateur');
    await lignes.nth(0).getByRole('button', { name: 'Vérifier' }).click();
    await expect(page.locator('.toast').filter({ hasText: 'Problème' }).first()).toContainText('Lectrice : table favorites, 11 ligne(s) revenue(s) sur 12');
    await expect(carte.locator('[data-bk]').nth(0)).toContainText('ne se restaure pas entièrement');
});
