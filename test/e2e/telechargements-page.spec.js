// La page Téléchargements : la liste d'abord, les réglages à côté.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

test('PC : la liste à gauche, les réglages à droite, visibles sans défiler', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await figer(page, 'dark');
    await page.goto('/downloads.html', { waitUntil: 'load' });
    const [liste, regl] = await Promise.all(['.dl-principal', '.dl-reglages'].map((s) => page.locator(s).boundingBox()));
    expect(regl.x).toBeGreaterThan(liste.x + liste.width);
    expect(Math.abs(regl.y - liste.y)).toBeLessThanOrEqual(2);
    expect(regl.y + regl.height).toBeLessThanOrEqual(900);
});

test('téléphone : la liste passe avant les réglages, rien ne déborde', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await figer(page, 'light');
    await page.goto('/downloads.html', { waitUntil: 'load' });
    const [liste, regl] = await Promise.all(['#dlBody', '.dl-reglages'].map((s) => page.locator(s).boundingBox()));
    expect(liste.y).toBeLessThan(regl.y);
    await page.locator('#dlRegles summary').click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('un réglage se change au clavier, comme une case', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/downloads.html', { waitUntil: 'load' });
    const c = page.getByRole('checkbox', { name: /Préparer les prochains chapitres/ });
    const avant = await c.isChecked();
    await c.focus();
    await page.keyboard.press('Space');
    expect(await c.isChecked()).toBe(!avant);
});
