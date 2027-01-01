// PLT-08 — le réglage « Versions d'essai » n'existe que dans l'app installée, et change ce qui est proposé.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('allumer « Versions d’essai » propose l’essai, l’éteindre revient à la version finie', async ({ page }) => {
    await page.route('**/api/health', async (r) => { const j = await (await r.fetch()).json(); await r.fulfill({ json: { ...j, version: '2.9.0' } }); });
    await page.route('https://api.github.com/**', (r) => r.fulfill({ json: /latest$/.test(r.request().url()) ? { tag_name: 'v2.9.0' }
        : [{ tag_name: 'v2.9.0' }, { tag_name: 'v2.10.0-essai.1', prerelease: true, body: '- Un essai' }] }));
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#appareils');
    const etat = page.locator('#appUpdateStatus');
    await expect(etat).toHaveText(/Tu as la dernière version/);
    const essai = page.getByRole('switch', { name: 'Versions d\'essai' });
    await essai.click();
    await expect(essai).toBeChecked();
    await expect(etat).toHaveText(/Version d’essai disponible\s: v2\.10\.0-essai\.1/);
    await page.locator('#btnDownloadUpdate').click();
    await expect(page.getByRole('dialog')).toContainText('elle peut avoir des défauts');
    await page.keyboard.press('Escape');
    await essai.click();
    await expect(etat).toHaveText(/Tu as la dernière version/);
});
