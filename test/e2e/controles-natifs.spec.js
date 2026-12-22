// Ce que le navigateur dessine (curseurs, cases, listes ouvertes, ascenseurs)
// suit le thème et l'accent de l'application.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block' });

test('sombre en thème sombre, clair en thème clair, à l’accent partout', async ({ page }) => {
    await figer(page, 'dark');
    await page.goto('/parametres.html#lecture');
    for (const [theme, attendu] of [['dark', 'dark'], ['amoled', 'dark'], ['light', 'normal'], ['contrast', 'normal']]) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await expect(page.locator('html'), theme).toHaveCSS('color-scheme', attendu);
        const [accent, voulu] = await page.evaluate(() => {
            const c = document.createElement('input'); c.type = 'checkbox'; document.body.append(c);
            const t = document.createElement('i'); t.style.color = 'var(--accent)'; document.body.append(t);
            const r = [getComputedStyle(c).accentColor, getComputedStyle(t).color]; c.remove(); t.remove(); return r;
        });
        expect(accent, theme).toBe(voulu);
    }
});

test('le lecteur de mangas reste sombre, même en thème clair', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1');
    await expect(page.locator('body')).toHaveCSS('color-scheme', 'dark');
});
