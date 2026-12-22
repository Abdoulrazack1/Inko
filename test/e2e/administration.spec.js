'use strict';
// FON-05 : l'écran d'administration contre les vraies routes. Seule la réponse
// « instance à plusieurs comptes » est simulée : la suite tourne en mode local.
const { test, expect } = require('@playwright/test');
const { ouvrir } = require('../helpers/e2e');

test.use({ serviceWorkers: 'block' });

test('suspendre puis rétablir un compte depuis les Paramètres', async ({ page }) => {
    const nom = 'Compte ' + Date.now().toString(36);
    const r = await page.request.post('/api/auth/register', { data: { username: nom, email: `${nom.replace(' ', '.')}@test.local`, password: 'phrase de test longue' } });
    expect(r.ok(), await r.text()).toBe(true);
    await page.context().clearCookies();

    await ouvrir(page, '/parametres.html#hub');
    await expect(page.locator('#inpUsername')).toBeAttached();
    await expect(page.locator('#moderationCard'), 'mode local : rien à administrer').toBeHidden();

    await page.route('**/api/auth/providers', (q) => q.fulfill({ json: { motDePasse: true } }));
    await page.reload();
    await page.locator('#modRecherche').fill(nom);
    const ligne = page.locator('[data-compte]');
    await expect(ligne).toHaveCount(1);
    await expect(ligne).toContainText(nom);
    await ligne.locator('[data-suspendre]').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Suspendre' }).click();
    await expect(ligne).toContainText('suspendu');
    await ligne.getByRole('button', { name: 'Rétablir' }).click();
    await expect(ligne).not.toContainText('suspendu');
});
