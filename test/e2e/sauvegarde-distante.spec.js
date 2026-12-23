// FEA-05, SAU-04 — la carte « Copie sur un autre serveur », serveur simulé.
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

test('un stockage S3 : ses propres champs, sa clé, et rien de l’autre service', async ({ page }) => {
    let etat = { active: true, type: 'webdav', url: 'https://nuage.exemple.fr/dav/', utilisateur: 'ines', parEnv: false, dernier: null }, recu = null;
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    await page.route('**/api/app/sauvegarde-distante', (r) => {
        if (r.request().method() === 'PUT') {
            recu = r.request().postDataJSON();
            const { motDePasse: _m, phrase: _p, ...montre } = recu;
            etat = { active: true, ...montre, region: 'fr-par', parEnv: false, dernier: null };
        }
        return r.fulfill({ json: etat });
    });
    await page.goto('/parametres.html#donnees');
    const carte = page.locator('#distanteCard');
    await expect(carte.getByLabel('Mot de passe')).toBeVisible({ timeout: 20000 });
    await expect(carte.getByLabel('Compartiment (bucket)')).toBeHidden();
    await carte.getByRole('button', { name: 'Stockage S3' }).click();
    // L'adresse de Nextcloud ne part pas chez l'autre service.
    await expect(carte.getByLabel('Adresse du service')).toHaveValue('');
    await expect(carte.getByLabel('Identifiant de clé')).toHaveValue('');
    await carte.getByLabel('Adresse du service').fill('https://s3.fr-par.scw.cloud');
    await carte.getByLabel('Compartiment (bucket)').fill('mes-copies');
    await carte.getByLabel('Dossier dans le compartiment (facultatif)').fill('Inko');
    await carte.getByLabel('Identifiant de clé').fill('cle-de-test');
    await carte.getByLabel('Clé secrète').fill('secret-de-test');
    await carte.getByLabel('Phrase secrète').fill('trois lapins bleus');
    if (process.env.INKO_CAPTURE) await carte.screenshot({ path: process.env.INKO_CAPTURE });
    await carte.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(carte.getByLabel('Région (facultatif)')).toHaveValue('fr-par');
    expect(recu).toMatchObject({ type: 's3', url: 'https://s3.fr-par.scw.cloud', compartiment: 'mes-copies', dossier: 'Inko', utilisateur: 'cle-de-test', motDePasse: 'secret-de-test' });
    await expect(carte.getByLabel('Clé secrète')).toHaveValue('');
    await expect(carte.getByRole('button', { name: 'Stockage S3' })).toHaveAttribute('aria-pressed', 'true');
});
