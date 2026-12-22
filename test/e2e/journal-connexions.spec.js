// CPT-16 : le journal des connexions se lit depuis la carte des sessions.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('voir le journal des connexions, échecs signalés', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const il = new Date(Date.now() - 3600e3).toISOString();
    await page.route(/\/auth\/connexions$/, (r) => r.fulfill({ json: [
        { methode: 'mot-de-passe', reussie: false, device: 'Firefox sur Windows', ip: '203.0.113.9', at: il },
        { methode: 'local', reussie: true, device: 'Chrome sur Linux', ip: '127.0.0.1', at: il },
    ] }));
    await page.goto('/parametres.html#compte');
    await expect(page.locator('#sessionsCard')).toBeVisible();
    await expect(page.locator('#journalConnexionsResume')).toContainText('1 tentative sans succès ces 30 derniers jours');
    await page.locator('#btnJournalConnexions').click();
    const feuille = page.getByRole('dialog', { name: 'Journal des connexions' });
    await expect(feuille.locator('li')).toHaveCount(2);
    await expect(feuille.locator('li.echec')).toContainText('Échec par mot de passe');
    await expect(feuille.locator('li.echec')).toContainText('Firefox sur Windows · 203.0.113.9');
    await expect(feuille.locator('li').nth(1)).toContainText('Connexion par cet ordinateur');
});

test('le vrai serveur note la connexion de cet ordinateur', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#compte');
    const lignes = await page.evaluate(() => window.API.auth.connexions());
    expect(Array.isArray(lignes)).toBe(true);
    for (const l of lignes) expect(Object.keys(l).sort()).toEqual(['at', 'device', 'ip', 'methode', 'reussie']);
});
