// HUB-03 : les captures du « Quoi de neuf » s'affichent, sans faire sauter la page ni déborder.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('quoi de neuf : captures chargées, légendées, à la largeur de l’écran', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/versions.html');
    const figures = page.locator('.ve-capture');
    await expect(figures.first()).toBeAttached();
    expect(await figures.count()).toBeGreaterThanOrEqual(2);
    for (const f of await figures.all()) {
        await f.scrollIntoViewIfNeeded();
        const img = f.locator('img');
        await expect.poll(() => img.evaluate((i) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
        expect(await img.getAttribute('alt')).toBe(await f.locator('figcaption').textContent());
        // Réservée avant chargement (largeur et hauteur posées), puis à l'échelle.
        const r = await img.evaluate((i) => ({ l: i.getBoundingClientRect().width, h: i.getBoundingClientRect().height, rapport: i.naturalHeight / i.naturalWidth }));
        expect(r.l).toBeLessThanOrEqual(390);
        expect(Math.abs(r.h / r.l - r.rapport)).toBeLessThan(0.02);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

// UXD-103 : une version à la fois, avec son adresse.
test('quoi de neuf : la liste des versions, la précédente, et Retour', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/versions.html');
    const actuelle = page.locator('#veNav [aria-current]'), numero = page.locator('.ve-version h2');
    await expect(page.locator('.ve-version')).toHaveCount(1);
    const derniere = await actuelle.locator('b').textContent();
    expect((await numero.textContent()).trim()).toBe(derniere);
    await page.getByRole('link', { name: /^Version précédente/ }).click();
    await expect(actuelle).not.toContainText(derniere);
    await expect(page.locator('.ve-version')).toBeFocused();
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await page.goBack();
    await expect(actuelle).toContainText(derniere);
    // Un lien direct vers une ancienne version ; la rangée l'amène à l'écran.
    await page.goto('/versions.html#v2.5.0');
    await page.reload();
    await expect(numero).toHaveText('2.5.0');
    await expect(actuelle).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
