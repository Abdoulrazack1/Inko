// UXD-17 : une secousse par sens, au doigt seulement, et un réglage qui coupe tout.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const espionner = (page) => page.addInitScript(() => {
    window['secousses'] = [];
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: (d) => { window['secousses'].push(d); return true; } });
});
const secousses = (page) => page.evaluate(() => window['secousses']);

test.describe('au doigt', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('un choix se sent, une erreur autrement, et le réglage coupe tout', async ({ page }) => {
        await espionner(page);
        await figer(page, 'dark');
        await page.goto('/parametres.html#lecture', { waitUntil: 'networkidle' });
        await expect.poll(() => page.evaluate(() => typeof window['MH'].vibrer)).toBe('function');
        // La ligne peut être dans un thème replié : on agit sur la case elle-même.
        await expect(page.locator('#rowVibrations')).not.toHaveAttribute('hidden');
        const avant = (await secousses(page)).length;
        await page.evaluate(() => window['MH'].toastErreur(new Error('essai')));
        await page.waitForTimeout(100);
        const erreur = (await secousses(page))[avant];
        expect(Array.isArray(erreur)).toBe(true);
        // Un choix : une durée seule, là où un échec est un motif.
        await expect.poll(async () => {
            await page.evaluate(() => window['MH'].vibrer('selection'));
            return (await secousses(page)).at(-1);
        }).toBe(8);

        await page.evaluate(() => document.getElementById('chkVibrations')?.click());
        const coupe = (await secousses(page)).length;
        await page.waitForTimeout(100);
        await page.evaluate(() => { window['MH'].vibrer('succes'); window['MH'].toastErreur(new Error('x')); });
        expect((await secousses(page)).length).toBe(coupe);
        await page.reload({ waitUntil: 'networkidle' });
        await expect(page.locator('#chkVibrations')).not.toBeChecked();
    });
});

test('à la souris : rien n’est chargé, le réglage reste caché', async ({ page }) => {
    await espionner(page);
    await figer(page, 'dark');
    await page.goto('/parametres.html#lecture', { waitUntil: 'networkidle' });
    expect(await page.evaluate(() => typeof window['MH'].vibrer)).toBe('undefined');
    await expect(page.locator('#rowVibrations')).toBeHidden();
});
