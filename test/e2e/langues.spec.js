// A11-02 : choisir l'espagnol, le portugais, l'allemand ou l'italien.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block' });

test('dans les paramètres : la page change tout de suite et le choix reste', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/parametres.html#lecture');
    const liste = page.locator('#selLangue');
    await expect(liste.locator('option')).toHaveCount(6);
    await liste.selectOption('es');
    await expect(page.getByRole('heading', { name: 'Apariencia', exact: true })).toBeVisible();
    await expect(page).toHaveTitle(/Ajustes/);
    await page.goto('/accueil.html');
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(page.getByRole('link', { name: 'Biblioteca' }).first()).toBeVisible();
    await page.goto('/parametres.html#lecture');
    await expect(liste).toHaveValue('es');
    await liste.selectOption('de');
    await expect(page.getByRole('heading', { name: 'Darstellung', exact: true })).toBeVisible();
    await liste.selectOption('fr');
    await expect(page.getByRole('heading', { name: 'Apparence', exact: true })).toBeVisible();
});

test('au premier lancement, chaque langue se présente dans la sienne', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/bienvenue.html');
    await page.getByRole('radio', { name: 'Italiano' }).check();
    await expect(page.getByRole('heading', { name: 'Quale lingua?' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('radio', { name: 'Italiano' })).toBeChecked();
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

test('en anglais, l’aide et le quoi de neuf restent en français, pas à moitié traduits', async ({ page }) => {
    await figer(page, 'light');
    await page.addInitScript(() => localStorage.setItem('inko_lang', 'en'));
    await page.goto('/aide.html');
    const sujets = page.locator('[lang="fr"]').filter({ hasText: 'Connecter mon téléphone au PC' });
    await expect(sujets.first()).toBeAttached();
    await expect(page.locator('main')).not.toContainText('Connect mon téléphone');
    await expect(page.getByRole('link', { name: 'Settings' }).first()).toBeAttached();
    await page.goto('/versions.html');
    await expect(page.locator('.ve-avant small')).toHaveText('Previous version');
});
