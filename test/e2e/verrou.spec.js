// CPT-09 : un code à l'ouverture, sur cet appareil.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('choisir un code, le retrouver à la réouverture, puis retirer le verrou', async ({ page, context }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#compte');
    const carte = page.locator('#cardVerrou');
    await expect(carte).toBeVisible();
    await expect(carte.locator('#verrouEtat')).toHaveText('Désactivé.');
    await carte.getByRole('button', { name: 'Choisir un code' }).click();
    const feuille = page.getByRole('dialog', { name: 'Choisir un code' });
    await feuille.getByLabel('Nouveau code (4 à 8 chiffres)').fill('12');
    await feuille.getByLabel('Encore une fois').fill('12');
    await feuille.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(feuille.locator('.mh-verrou-erreur')).toHaveText('Le code doit compter de 4 à 8 chiffres.');
    await feuille.getByLabel('Nouveau code (4 à 8 chiffres)').fill('2468');
    await feuille.getByLabel('Encore une fois').fill('2469');
    await feuille.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(feuille.locator('.mh-verrou-erreur')).toHaveText('Les deux codes ne sont pas les mêmes.');
    await feuille.getByLabel('Encore une fois').fill('2468');
    await feuille.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(carte.locator('#verrouEtat')).toHaveText('Activé : un code est demandé à l’ouverture.');
    // Le code n'est jamais gardé en clair.
    const garde = await page.evaluate(() => localStorage.getItem('inko_verrou'));
    expect(garde).not.toContain('2468');

    // Naviguer dans la même session ne redemande rien.
    await page.goto('/bibliotheque.html');
    await expect(page.locator('.mh-verrou')).toHaveCount(0);

    // Une nouvelle ouverture (nouvel onglet = nouvelle session) : la page est masquée, le code est demandé.
    const autre = await context.newPage();
    await autre.goto('/accueil.html');
    const ecran = autre.getByRole('dialog', { name: 'Inko est verrouillé' });
    await expect(ecran).toBeVisible();
    await expect(autre.locator('html')).toHaveAttribute('data-verrou', '');
    await expect(ecran.getByLabel('Code')).toBeFocused();
    await expect(autre.locator('#main')).toBeHidden();
    await ecran.getByLabel('Code').fill('1111');
    await ecran.getByRole('button', { name: 'Déverrouiller' }).click();
    await expect(ecran.locator('.mh-verrou-erreur')).toHaveText('Code incorrect.');
    await ecran.getByLabel('Code').fill('2468');
    await ecran.getByRole('button', { name: 'Déverrouiller' }).click();
    await expect(ecran).toHaveCount(0);
    await expect(autre.locator('html')).not.toHaveAttribute('data-verrou', '');

    // Retirer le verrou demande le code.
    await autre.goto('/parametres.html#compte');
    await autre.locator('#cardVerrou').getByRole('button', { name: 'Retirer le verrou' }).click();
    const retrait = autre.getByRole('dialog', { name: 'Retirer le verrou' });
    await retrait.getByLabel('Code actuel').fill('2468');
    await retrait.getByRole('button', { name: 'Retirer' }).click();
    await expect(autre.locator('#verrouEtat')).toHaveText('Désactivé.');
    expect(await autre.evaluate(() => localStorage.getItem('inko_verrou'))).toBeNull();
});

test('trop d’essais : une attente avant de réessayer', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#compte');
    await page.evaluate(() => window.MH.verrou.definir('9753'));
    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/accueil.html');
    const ecran = page.getByRole('dialog', { name: 'Inko est verrouillé' });
    for (let i = 0; i < 5; i++) {
        await ecran.getByLabel('Code').fill('0000');
        await ecran.getByRole('button', { name: 'Déverrouiller' }).click();
        await expect(ecran.locator('.mh-verrou-erreur')).toHaveText('Code incorrect.');
    }
    await ecran.getByLabel('Code').fill('9753');
    await ecran.getByRole('button', { name: 'Déverrouiller' }).click();
    await expect(ecran.locator('.mh-verrou-erreur')).toContainText('Trop d’essais. Réessayez dans');
    await page.evaluate(() => localStorage.removeItem('inko_verrou'));
});
