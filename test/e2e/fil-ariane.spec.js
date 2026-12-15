// DS-11 : un retour cohérent et un fil d'Ariane depuis chaque page secondaire.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const fil = (page) => page.locator('nav.mh-ariane');
const textes = (page) => fil(page).locator('li').allInnerTexts();

test.describe('grand écran', () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('une page secondaire ouverte directement montre sa place', async ({ page }) => {
        await passerPremierLancement(page, { consentement: true });
        await page.goto('/historique.html');
        await expect(fil(page)).toBeVisible();
        expect(await textes(page)).toEqual(['Accueil', 'Profil', 'Historique de lecture']);
        await expect(fil(page).locator('[aria-current="page"]')).toHaveText('Historique de lecture');
        await expect(fil(page).getByRole('link', { name: 'Profil' })).toHaveAttribute('href', 'profil.html');
    });

    test('le fil remonte jusqu’aux paramètres pour « Quoi de neuf »', async ({ page }) => {
        await passerPremierLancement(page, { consentement: true });
        await page.goto('/versions.html');
        expect(await textes(page)).toEqual(['Accueil', 'Profil', 'Paramètres', 'Quoi de neuf']);
    });

    test('venant de la recherche, une fiche y renvoie', async ({ page }) => {
        await passerPremierLancement(page, { consentement: true });
        await page.goto('/recherche.html');
        await page.evaluate(() => history.replaceState({}, '', 'recherche.html?q=test'));
        await page.evaluate(() => { location.href = '/serie.html?id=inconnu&source=weebcentral'; });
        await page.waitForURL(/serie\.html/);
        const lien = fil(page).getByRole('link', { name: 'Recherche' });
        await expect(lien).toHaveAttribute('href', '/recherche.html?q=test');
        expect((await textes(page)).slice(0, 2)).toEqual(['Accueil', 'Recherche']);
    });

    test('les racines et les pages de l’en-tête n’en ont pas', async ({ page }) => {
        await passerPremierLancement(page, { consentement: true });
        for (const p of ['accueil', 'catalogue', 'bibliotheque', 'parametres', 'sources']) {
            await page.goto(`/${p}.html`);
            await expect(page.locator('#main')).toBeAttached();
            await expect(fil(page), p).toHaveCount(0);
        }
    });
});

test.describe('téléphone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('« Téléchargements » a un retour, qui ramène à la bibliothèque', async ({ page }) => {
        await passerPremierLancement(page, { consentement: true });
        await page.goto('/downloads.html');
        await expect(fil(page)).toBeHidden();
        const retour = page.locator('.appbar-retour');
        await expect(retour).toBeVisible();
        await retour.click();
        await page.waitForURL(/bibliotheque\.html/);
    });

    test('ouverte par un lien direct, « Sources » revient aux paramètres', async ({ page }) => {
        await passerPremierLancement(page, { consentement: true });
        await page.goto('/sources.html');
        await page.locator('.appbar-retour').click();
        await page.waitForURL(/parametres\.html/);
    });

    test('venant d’une page d’Inko, le retour y revient', async ({ page }) => {
        await passerPremierLancement(page, { consentement: true });
        await page.goto('/bibliotheque.html');
        await page.evaluate(() => { location.href = '/stats.html'; });
        await page.waitForURL(/stats\.html/);
        await page.locator('.appbar-retour').click();
        await page.waitForURL(/bibliotheque\.html/);
    });

    test('les cinq onglets n’ont pas de retour', async ({ page }) => {
        await passerPremierLancement(page, { consentement: true });
        for (const p of ['accueil', 'catalogue', 'bibliotheque', 'recherche', 'profil']) {
            await page.goto(`/${p}.html`);
            await expect(page.locator('.appbar')).toBeAttached();
            await expect(page.locator('.appbar-retour'), p).toHaveCount(0);
        }
    });
});
