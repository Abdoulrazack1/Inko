// M45 : sur papier, le contenu seul, en clair, même depuis un thème sombre.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR', viewport: { width: 1280, height: 900 } });

test('les statistiques s’impriment sans barres ni boutons, en clair', async ({ page }) => {
    await figer(page, 'dark');
    await page.addInitScript(() => { window.print = () => { window.__impressions = (window.__impressions || 0) + 1; }; });
    await page.goto('/stats.html');
    await page.locator('#stImprimer').click();
    expect(await page.evaluate(() => window.__impressions)).toBe(1);

    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    for (const s of ['.site-header', '.mobile-nav', '#stImprimer', '#stBlocs', '.footer-liens']) await expect(page.locator(s).first()).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Tes statistiques' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Objectifs' }).first()).toBeVisible();

    await page.emulateMedia({ media: null });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('#stImprimer')).toBeVisible();
});

test('le journal propose d’imprimer, sauf dans l’application Android', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/notes.html');
    await page.getByRole('button', { name: 'Plus d’actions' }).first().click();
    await expect(page.getByRole('menuitem', { name: 'Imprimer' })).toBeVisible();
    await page.addInitScript(() => { window.Capacitor = {}; });
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Plus d’actions' }).first().click();
    await expect(page.getByRole('menuitem', { name: 'Exporter en Markdown' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Imprimer' })).toHaveCount(0);
});
