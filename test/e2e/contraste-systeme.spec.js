// UXD-10 : « Plus de contraste » du système, et le mode contraste élevé de Windows.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const theme = (page) => page.evaluate(() => document.documentElement.dataset.theme);

test('sans choix, « plus de contraste » du système ouvre l’édition contraste, et la quitte avec lui', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.emulateMedia({ contrast: 'more' });
    await page.goto('/aide.html');
    expect(await theme(page)).toBe('contrast');
    await page.emulateMedia({ contrast: 'no-preference' });
    await expect.poll(() => theme(page)).toBe('dark');
});

test('un thème choisi reste choisi', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript(() => localStorage.setItem('mh_prefs', JSON.stringify({ theme: 'dark' })));
    await page.emulateMedia({ contrast: 'more' });
    await page.goto('/aide.html');
    expect(await theme(page)).toBe('dark');
});

test('contraste élevé de Windows : le focus se voit, les boutons ont un bord', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto('/aide.html');
    const bouton = page.locator('.btn:visible').first();
    await bouton.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const style = await page.evaluate(() => {
        const el = document.activeElement;
        const s = getComputedStyle(el);
        return { outline: s.outlineStyle, largeur: parseFloat(s.outlineWidth) };
    });
    expect(style.outline).toBe('solid');
    expect(style.largeur).toBeGreaterThanOrEqual(2);
    const bord = await bouton.evaluate((el) => getComputedStyle(el).borderTopStyle);
    expect(bord).toBe('solid');
});
