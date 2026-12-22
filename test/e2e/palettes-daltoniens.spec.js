// A11-08 : choisir une palette pour daltoniens dans les réglages ; elle
// s'applique tout de suite, tient au rechargement, et repart avec « Réinitialiser ».
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('la palette rouge-vert change les teintes de signal, pas l’accent', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#lecture');
    const teinte = (v) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), v);
    const vertAvant = await teinte('--green'), accentAvant = await teinte('--accent');
    const seg = page.locator('#segDaltonisme');
    await seg.getByRole('button', { name: 'Rouge-vert' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-daltonisme', 'rouge-vert');
    expect(await teinte('--green')).not.toBe(vertAvant);
    expect(await teinte('--accent')).toBe(accentAvant);

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-daltonisme', 'rouge-vert');
    await expect(seg.locator('button.active')).toHaveText('Rouge-vert');

    // D'autres pages la portent aussi.
    await page.goto('/bibliotheque.html');
    await expect(page.locator('html')).toHaveAttribute('data-daltonisme', 'rouge-vert');

    await page.goto('/parametres.html#lecture');
    await seg.getByRole('button', { name: 'D’origine' }).or(seg.getByRole('button', { name: "D'origine" })).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-daltonisme', /./);
    expect(await teinte('--green')).toBe(vertAvant);
});
