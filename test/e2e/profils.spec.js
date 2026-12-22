// CPT-08 : « Qui lit ? » à l'ouverture, quand plusieurs profils sont ouverts sur l'appareil.
// Le serveur d'essai est en mode local (un seul compte) : le choix réel entre
// comptes est éprouvé par server/test/profils.db.test.js et
// test/unit/interface/comportement-profils.test.js.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('la question est posée une fois par ouverture, puis l’ordinateur en mode local le dit', async ({ page, context }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#compte');
    await expect(page.locator('#cardProfils')).toBeHidden();   // mode local : un seul compte
    // Un appareil qui a connu deux profils, dans une nouvelle session.
    await page.evaluate(() => { localStorage.setItem('inko_profils', JSON.stringify({ n: 2 })); sessionStorage.clear(); });
    await page.goto('/bibliotheque.html');
    await expect(page).toHaveURL(/\/profils\.html\?retour=bibliotheque\.html$/);
    await expect(page.getByRole('heading', { name: 'Qui lit ?' })).toBeVisible();
    await expect(page.locator('#pfLocal')).toBeVisible();
    await expect(page.locator('#pfAjouter')).toBeHidden();
    // Le profil ouvert ramène là où on allait, et la question n'est plus posée.
    await page.locator('.pf-profil[aria-current="true"]').click();
    await expect(page).toHaveURL(/\/bibliotheque\.html$/);
    await page.goto('/accueil.html');
    await expect(page).toHaveURL(/\/accueil\.html$/);
    // Le serveur a dit « mode local » : une autre ouverture ne demande plus.
    const autre = await context.newPage();
    await autre.goto('/accueil.html');
    await expect(autre).toHaveURL(/\/accueil\.html$/);
    expect(await autre.evaluate(() => JSON.parse(localStorage.getItem('inko_profils')))).toMatchObject({ n: 1, local: true });
});
