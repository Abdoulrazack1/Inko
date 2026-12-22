// BIB-19 : la bibliothèque en tableau et en étagère.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const titres = (page) => page.locator('#libGrid .lib2-title').allTextContents();

test('tableau : un titre de colonne trie, un second clic inverse, les colonnes se choisissent', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await figer(page, 'dark');
    await page.goto('/bibliotheque.html');
    await page.getByRole('button', { name: 'Vue tableau' }).click();
    await expect(page.locator('.lt-rangee')).toHaveCount(6);
    await page.getByRole('button', { name: 'Trier par : Titre' }).click();
    const az = await titres(page);
    expect(az).toEqual([...az].sort((a, b) => a.localeCompare(b)));
    await expect(page.locator('#libSort')).toHaveValue('title');
    await expect(page.locator('.lt-tri.on')).toBeFocused();
    await page.keyboard.press('Enter');
    expect(await titres(page)).toEqual([...az].reverse());

    await page.getByRole('button', { name: 'Choisir les colonnes' }).click();
    await page.getByRole('checkbox', { name: 'Source' }).uncheck();
    await page.getByRole('checkbox', { name: 'Ajoutée le' }).check();
    await page.getByRole('button', { name: 'Terminé' }).click();
    await expect(page.locator('.lt-tete [data-col="source"]')).toHaveCount(0);
    await expect(page.locator('.lt-tete [data-col="ajout"]')).toBeVisible();

    // La ligne reste une série comme les autres : sélection, puis panneau.
    await page.locator('#btnLibSelect').click();
    await page.locator('.lt-rangee').first().click();
    await expect(page.locator('.lt-rangee.selected')).toHaveCount(1);
    await page.reload();
    await expect(page.locator('.lt-rangee')).toHaveCount(6);
});

test('étagère : des dos de livres nommés, et rien ne déborde au téléphone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await figer(page, 'light');
    await page.goto('/bibliotheque.html');
    await page.locator('#btnLibFilters').click();
    await page.getByRole('button', { name: 'Vue étagère' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.lt-dos')).toHaveCount(6);
    await expect(page.getByRole('link', { name: /^Kaze no Uta, / })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator('#btnLibFilters').click();
    await page.getByRole('button', { name: 'Vue tableau' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.lt-rangee')).toHaveCount(6);
    await expect(page.locator('.lt-rangee [data-col="source"]').first()).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
