// A11-02 : choisir la langue des menus, parmi celles qui sont prêtes.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block' });

test('dans les paramètres : la page change tout de suite et le choix reste', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/parametres.html#lecture');
    const liste = page.locator('#selLangue');
    await expect(liste.locator('option')).toHaveText(['Français', 'English', 'Deutsch', 'Español', 'Italiano', 'Português']);
    await liste.selectOption('it');
    await expect(page.getByRole('heading', { name: 'Aspetto', exact: true })).toBeVisible();
    await liste.selectOption('en');
    await expect(page.getByRole('heading', { name: 'Appearance', exact: true })).toBeVisible();
    await page.goto('/accueil.html');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.goto('/parametres.html#lecture');
    await expect(liste).toHaveValue('en');
    await liste.selectOption('fr');
    await expect(page.getByRole('heading', { name: 'Apparence', exact: true })).toBeVisible();
});

test('une langue se relit par l’adresse, et reste à qui l’a choisie', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/parametres.html?langue=es#lecture');
    await expect(page.getByRole('heading', { name: 'Apariencia', exact: true })).toBeVisible();
    await expect(page).toHaveTitle(/Ajustes/);
    await page.evaluate(() => localStorage.setItem('inko_lang', 'de'));
    await page.goto('/parametres.html#lecture');
    await expect(page.getByRole('heading', { name: 'Darstellung', exact: true })).toBeVisible();
    const liste = page.locator('#selLangue');
    await expect(liste).toHaveValue('de');
    await liste.selectOption('fr');
    await expect(page.getByRole('heading', { name: 'Apparence', exact: true })).toBeVisible();
});

test('au premier lancement, chaque langue se présente dans la sienne', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/bienvenue.html');
    await expect(page.locator('input[name="bvLangue"]')).toHaveCount(6);
    await page.getByRole('radio', { name: 'Português' }).check();
    await expect(page.getByRole('heading', { name: 'Qual idioma?' })).toBeVisible();
    await page.getByRole('radio', { name: 'English' }).check();
    await expect(page.getByRole('heading', { name: 'Which language?' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('radio', { name: 'English' })).toBeChecked();
});

// L'allemand a les mots les plus longs : rien ne doit déborder sur un téléphone.
for (const p of ['accueil', 'bibliotheque', 'parametres', 'recherche', 'downloads', 'profil', 'bienvenue']) {
    test(`en allemand, au téléphone : ${p} tient dans l’écran`, async ({ page }) => {
        await page.setViewportSize({ width: 360, height: 740 });
        await figer(page, 'light');
        await page.addInitScript(() => localStorage.setItem('inko_lang', 'de'));
        await page.goto(`/${p}.html`);
        await expect(page.locator('html')).toHaveAttribute('lang', 'de');
        await page.waitForLoadState('load');
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
}

test('en anglais, l’aide est entièrement en anglais ; le quoi de neuf garde ses titres', async ({ page }) => {
    await figer(page, 'light');
    await page.addInitScript(() => localStorage.setItem('inko_lang', 'en'));
    await page.goto('/aide.html');
    const sujets = page.locator('[lang="en"]').filter({ hasText: 'Connect my phone to the PC' });
    await expect(sujets.first()).toBeAttached();
    await expect(page.locator('main [lang="fr"]')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('téléphone');
    await expect(page.getByRole('link', { name: 'Settings' }).first()).toBeAttached();
    await page.goto('/versions.html');
    await expect(page.locator('.ve-avant small')).toHaveText('Previous version');
});
