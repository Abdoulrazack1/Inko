// MAJ-06 : créer les adresses du flux RSS et de l'agenda ICS depuis
// Paramètres, les lire, puis les couper. Le compte de test finit sans adresse.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('créer, lire puis couper les adresses du flux et de l’agenda', async ({ page, request }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#appareils');
    const carte = page.locator('#cardFlux');
    await expect(carte).toBeVisible();
    await expect(page.locator('#fluxEtat')).toHaveText('Adresses fermées');
    await page.locator('#btnFluxCreer').click();
    await expect(page.locator('#fluxFiche')).toBeVisible();
    const rss = await page.locator('#fluxRss').textContent();
    const ics = await page.locator('#fluxIcs').textContent();
    expect(rss).toMatch(/\/api\/flux\/inkf_[\w-]+\/nouveautes\.rss$/);
    await expect(page.locator('#fluxEtat')).toHaveText('Adresses ouvertes');

    // Un lecteur de flux et un agenda, sans session.
    const r = await request.get(rss);
    expect(r.status()).toBe(200);
    expect(await r.text()).toContain('<rss version="2.0">');
    const c = await request.get(ics);
    expect(c.status()).toBe(200);
    expect(await c.text()).toContain('BEGIN:VCALENDAR');

    await page.locator('#btnFluxRevoquer').click();
    await page.locator('.mh-modal').getByRole('button', { name: 'Couper' }).click();
    await expect(page.locator('#fluxEtat')).toHaveText('Adresses fermées');
    await expect(page.locator('#fluxFiche')).toBeHidden();
    expect((await request.get(rss)).status()).toBe(404);
});
