// FEA-05 — la carte « Copie sur un autre serveur », serveur simulé.
'use strict';
const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: 'block' });

test('régler, copier, lire un échec ; rien ne dépasse au téléphone', async ({ page }) => {
    let etat = { active: false, dernier: null }, recu = null;
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    await page.route('**/api/app/sauvegarde-distante**', (r) => {
        if (r.request().method() === 'PUT') { recu = r.request().postDataJSON(); etat = { active: true, url: recu.url, utilisateur: recu.utilisateur, parEnv: false, dernier: null }; }
        return r.fulfill({ json: etat });
    });
    await page.route('**/api/app/sauvegarde-distante/copier', (r) => r.fulfill({ json: { ...etat, dernier: { ok: false, le: '2026-12-12', erreur: 'Plus de place sur le serveur distant.' } } }));
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/parametres.html#donnees');
    await expect(page.locator('#distEtat')).toHaveText('Aucun serveur réglé.', { timeout: 20000 });
    await expect(page.locator('#distActions')).toBeHidden();
    await page.fill('#distUrl', 'https://nuage.exemple.fr/dav/');
    await page.fill('#distCompte', 'ines');
    await page.fill('#distPasse', 'mdp-de-test');
    await page.fill('#distPhrase', 'trois lapins bleus');
    await page.click('#distEnregistrer');
    await expect(page.locator('#distActions')).toBeVisible();
    expect(recu.phrase).toBe('trois lapins bleus');
    await expect(page.locator('#distPasse')).toHaveValue('');
    await page.click('#distCopier');
    await expect(page.locator('#distEtat')).toContainText('Plus de place');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator('#distanteCard').screenshot({ path: process.env.CAPTURE_DISTANTE || 'test-results/distante.png' });
});
