// Où l'on est se lit pareil partout : l'entrée allumée est celle de la page, le
// titre est à la même hauteur, la légende sous la couverture à son bord.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

test('PC : chaque entrée de la barre allume la sienne, titre à la même hauteur', async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await figer(page, 'dark');
    const hauts = {};
    for (const p of ['notes', 'collections', 'downloads', 'stats', 'sources']) {
        await page.goto(`/${p}.html`, { waitUntil: 'load' });
        await expect(page.locator('.header-nav a[aria-current="page"]'), p).toHaveCount(1);
        await expect(page.locator('.header-nav a[aria-current="page"]')).toHaveAttribute('href', `${p}.html`);
        await expect(page.locator('.mh-ariane:visible'), p).toHaveCount(0);
        hauts[p] = await page.locator('main h1').first().evaluate((e) => Math.round(e.getBoundingClientRect().top));
    }
    const v = Object.values(hauts);
    expect(Math.max(...v) - Math.min(...v), JSON.stringify(hauts)).toBeLessThanOrEqual(6);
});

test('téléphone : « Téléchargements » reste sous l’onglet Bibliothèque', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await figer(page, 'light');
    await page.goto('/downloads.html', { waitUntil: 'load' });
    await expect(page.locator('.mobile-nav .active')).toHaveText(/Bibliothèque/);
});

test('catalogue : le titre commence au bord de la couverture', async ({ page }) => {
    await figer(page, 'dark');
    for (const w of [390, 1440]) {
        await page.setViewportSize({ width: w, height: 900 });
        await page.goto('/catalogue.html', { waitUntil: 'networkidle' });
        const ecart = await page.locator('.manga-card').first().evaluate((c) => {
            const x = (s) => /** @type {Element} */ (c.querySelector(s)).getBoundingClientRect().left;
            return Math.abs(x('.manga-card-title') - x('.manga-card-cover'));
        });
        expect(ecart, String(w)).toBeLessThanOrEqual(1);
    }
});
