// HUB-01 : l'assistant de premier lancement.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement, EULA_KEY } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });

const etapeVisible = (page) => page.locator('.bv-etape:not([hidden]) h2');

// L'étape « Sources » désactive des sources, et le réglage suit le compte de
// test : sans ce nettoyage, les specs suivantes (catalogue-liste) ne
// voyaient plus qu'une source.
test.afterEach(async ({ page }) => {
    await page.evaluate(async () => {
        try { localStorage.removeItem('inko_disabled_sources'); } catch (e) { /* stockage fermé */ }
        if (window.API?.isLoggedIn?.()) await window.API.me.saveSettings({ disabledSources: [] }).catch(() => {});
    }).catch(() => {});
});

test('six étapes, une à la fois, chacune appliquée tout de suite', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/bienvenue.html');
    await expect(page.locator('#bvEtapes li')).toHaveCount(7);
    await expect(etapeVisible(page)).toHaveText('Langue');
    await expect(page.locator('#bvEtapes [aria-current="step"]')).toContainText('Langue');
    await expect(page.locator('#bvPrec')).toBeHidden();

    await page.locator('#bvSuiv').click();
    await expect(etapeVisible(page)).toHaveText('Thème');
    await expect(etapeVisible(page)).toBeFocused();
    await page.getByLabel('Sombre').check();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByLabel('Clair').check();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.locator('#bvSuiv').click();
    await expect(etapeVisible(page)).toHaveText('Sources');
    const cases = page.locator('#bvSources input[data-source]');
    await expect(cases.first()).toBeVisible();
    const n = await cases.count();
    const premiere = await cases.first().getAttribute('data-source');
    await cases.first().uncheck();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('inko_disabled_sources') || '[]'))).toContain(premiere);
    // On ne peut pas tout décocher : la dernière reste.
    for (let k = 1; k < n; k++) await cases.nth(k).click();
    await expect(page.locator('#bvSources input[data-source]:checked')).toHaveCount(1);
    await cases.first().check();

    // Quitter et revenir reprend à la même étape.
    await page.reload();
    await expect(etapeVisible(page)).toHaveText('Sources');

    await page.locator('#bvPasser').click();
    await expect(etapeVisible(page)).toHaveText('Importer');
    await expect(page.getByRole('button', { name: 'Choisir le fichier' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Importer des fichiers' })).toHaveAttribute('href', 'import.html');
    await page.locator('#bvPasser').click();
    await expect(etapeVisible(page)).toHaveText('Sauvegarde');
    await expect(page.getByRole('button', { name: 'Créer la sauvegarde' })).toBeVisible();
    await page.locator('#bvSuiv').click();
    await expect(etapeVisible(page)).toHaveText('Téléphone');
    await expect(page.locator('#bvSuiv')).toHaveText('Terminer');
    await expect(page.getByRole('button', { name: 'Afficher le code' })).toBeVisible();
    await page.locator('#bvSuiv').click();
    await expect(etapeVisible(page)).toHaveText('C’est prêt');
    await expect(page.locator('#bvSuiv')).toBeHidden();
    await expect(page.locator('#bvPasser')).toBeHidden();
    const etat = await page.evaluate(() => JSON.parse(localStorage.getItem('inko_bienvenue')));
    expect(etat.fini).toBe(true);
    expect(etat.vues).toEqual(expect.arrayContaining(['theme', 'sauvegarde', 'appareil']));
    expect(etat.vues).not.toContain('import');
});

test('les pastilles mènent à une étape, et l’assistant fini repart du début', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript(() => localStorage.setItem('inko_bienvenue', JSON.stringify({ etape: 6, vues: [], fini: true })));
    await page.goto('/bienvenue.html');
    await expect(etapeVisible(page)).toHaveText('Langue');
    await page.locator('#bvEtapes').getByRole('button', { name: /Sauvegarde/ }).click();
    await expect(etapeVisible(page)).toHaveText('Sauvegarde');
    await page.locator('#bvPrec').click();
    await expect(etapeVisible(page)).toHaveText('Importer');
});

test('les paramètres et la fin de la visite y mènent', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#aide');
    await expect(page.getByRole('link', { name: 'Ouvrir l’assistant' })).toHaveAttribute('href', 'bienvenue.html');
});

test('la dernière diapositive de la visite propose l’assistant', async ({ page }) => {
    await page.addInitScript(([e]) => { localStorage.setItem(e, '1'); localStorage.setItem('inko_consent', '1'); localStorage.setItem('inko_tour_reprise', '2'); }, [EULA_KEY]);
    await page.goto('/accueil.html');
    const lien = page.locator('.itr-lien');
    await expect(lien).toHaveText('Régler Inko pas à pas');
    await lien.click();
    await page.waitForURL(/bienvenue\.html/);
    expect(await page.evaluate(() => localStorage.getItem('inko_tour_done'))).toBe('1');
});
