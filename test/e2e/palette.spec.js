// La palette (Ctrl+K, « Plus » au téléphone), l'aide des touches et les
// annonces : trois fenêtres refaites avec les composants communs (UXD-04).
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { passerPremierLancement } = require('../helpers/e2e');

test.use({ serviceWorkers: 'block' });

test('Ctrl+K, au clavier seul : choisir, ouvrir, et « retour » ramène du premier coup', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/bibliotheque.html');
    await expect(page.locator('.lib2-card').first()).toBeVisible();
    await page.keyboard.press('Control+k');
    const fenetre = page.getByRole('dialog', { name: 'Aller à une page ou chercher une série' });
    await expect(fenetre).toBeVisible();
    const champ = page.getByRole('combobox', { name: 'Chercher une série, une page ou une action' });
    await expect(champ).toBeFocused();
    await expect(fenetre.getByRole('option', { selected: true })).toHaveText('Accueil');
    await page.keyboard.press('ArrowDown');
    await expect(fenetre.getByRole('option', { selected: true })).toHaveText('Catalogue');
    await expect(champ).toHaveAttribute('aria-activedescendant', 'cmd-1');

    // Sans accent, dans le désordre des mots.
    await champ.fill('lecture historique');
    await expect(fenetre.getByRole('option', { selected: true })).toHaveText('Historique de lecture');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/historique\.html/);
    await page.goBack();
    await expect(page).toHaveURL(/bibliotheque\.html/);
    await expect(page.locator('#cmdPalette')).toHaveCount(0);
});

test('une action se lance une fois la fenêtre fermée', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/bibliotheque.html');
    await page.keyboard.press('Control+k');
    await page.locator('#cmdInput').fill('raccourcis');
    await page.keyboard.press('Enter');
    const aide = page.getByRole('dialog', { name: 'Raccourcis clavier' });
    await expect(aide).toBeVisible();
    await expect(page.locator('#cmdPalette')).toHaveCount(0);
    await expect(aide.getByRole('listitem').filter({ hasText: 'Palette de commandes' })).toContainText('CtrlK');
    await page.keyboard.press('Escape');
    await expect(aide).toHaveCount(0);
});

test('au téléphone, « Plus » montre les pages que la barre du bas n’a pas', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await figer(page, 'light');
    await page.goto('/bibliotheque.html');
    await page.getByRole('button', { name: 'Plus de sections' }).click();
    const pages = page.getByRole('group', { name: 'Aller à' });
    await expect(pages.getByRole('option', { name: 'Statistiques' })).toBeVisible();
    await expect(pages.getByRole('option', { name: 'Catalogue' })).toHaveCount(0);
    // Trois tuiles par rang, toutes sous le doigt.
    const boites = await pages.getByRole('option').evaluateAll((l) => l.slice(0, 3).map((e) => e.getBoundingClientRect().top));
    expect(new Set(boites.map(Math.round)).size).toBe(1);
    await page.locator('#cmdFermer').click();
    await expect(page.locator('#cmdPalette')).toHaveCount(0);
});

test('l’annonce des données locales ne couvre pas les onglets et ne revient pas', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await passerPremierLancement(page);
    await page.goto('/bibliotheque.html');
    const annonce = page.locator('#inkoConsent');
    await expect(annonce).toBeVisible();
    await expect(annonce).toHaveAttribute('role', 'status');
    const bas = await annonce.evaluate((e) => Math.round(e.getBoundingClientRect().bottom));
    const haut = await page.locator('.mobile-nav').evaluate((e) => Math.round(e.getBoundingClientRect().top));
    expect(bas).toBeLessThanOrEqual(haut);
    await page.getByRole('button', { name: 'J’ai compris' }).click();
    await expect(annonce).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.mobile-nav')).toBeVisible();
    await page.waitForTimeout(1200);
    await expect(annonce).toHaveCount(0);
});

test('modifier son profil : l’aperçu suit la saisie et l’emoji choisi', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/profil.html');
    await page.getByRole('button', { name: 'Éditer', exact: true }).click();
    const fenetre = page.getByRole('dialog', { name: 'Éditer le profil' });
    await expect(fenetre).toBeVisible();
    await fenetre.getByRole('button', { name: '🦊' }).click();
    await expect(page.locator('#epApercu')).toHaveText('🦊');
    await expect(fenetre.getByRole('button', { name: '🦊' })).toHaveAttribute('aria-pressed', 'true');
    await fenetre.getByLabel('Lettre ou emoji').fill('ab');
    await expect(page.locator('#epApercu')).toHaveText('AB');
    await fenetre.getByRole('button', { name: 'Annuler' }).click();
    await expect(fenetre).toHaveCount(0);
});

test('au téléphone : changer de thème en deux appuis', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await figer(page, 'light');
    await page.goto('/accueil.html');
    await page.locator('#mnavMore').click();
    await page.getByRole('option', { name: 'Passer en thème sombre' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.locator('#mnavMore').click();
    await expect(page.getByRole('option', { name: 'Passer en thème clair' })).toBeVisible();
});
