// INT-07 : le favori et l'extension mènent la page qu'on regarde vers Inko.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const JSZip = require('../../web/assets/vendor/jszip.min.js');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('le favori ouvre Inko avec l’adresse et le titre de la page', async ({ page, context, baseURL }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#cardNavigateur');
    const favori = page.locator('#navFavori');
    await expect(favori).toHaveAttribute('href', /^javascript:/);
    // Ici, un clic explique quoi en faire au lieu de se lancer sur Inko lui-même.
    await favori.click();
    await expect(page.locator('.toast', { hasText: 'Glisse-le' })).toBeVisible();
    const code = decodeURIComponent((await favori.getAttribute('href')).slice('javascript:'.length));

    await context.route('https://ailleurs.test/**', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Vinland Saga | Ailleurs</title><h1>Vinland Saga</h1>' }));
    const autre = await context.newPage();
    await autre.goto('https://ailleurs.test/oeuvre/7');
    const [arrivee] = await Promise.all([context.waitForEvent('page'), autre.evaluate(code)]);
    await arrivee.waitForURL(/recherche\.html/);
    const u = new URL(arrivee.url());
    expect(u.origin).toBe(new URL(baseURL).origin);
    await expect(arrivee.locator('#seInput')).toHaveValue('Vinland Saga');
});

test('l’archive de l’extension connaît l’adresse de cet Inko', async ({ page, baseURL }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#cardNavigateur');
    const [recu] = await Promise.all([page.waitForEvent('download'), page.locator('#navExtension').click()]);
    expect(recu.suggestedFilename()).toBe('ouvrir-dans-inko.zip');
    const zip = await JSZip.loadAsync(fs.readFileSync(await recu.path()));
    const manifeste = JSON.parse(await zip.file('manifest.json').async('string'));
    for (const f of [manifeste.background.service_worker, manifeste.options_ui.page, 'page.js', ...Object.values(manifeste.icons)]) expect(zip.file(f), f).toBeTruthy();
    expect(JSON.parse(await zip.file('adresse.json').async('string'))).toEqual({ application: false, hub: new URL(baseURL).origin });
    await expect(page.locator('#navPas')).toHaveAttribute('open', '');
});
