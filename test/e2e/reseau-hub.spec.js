// CNF-07 : proxy, réseau par source et DNS chiffré, depuis les Paramètres.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });

test.afterEach(async ({ request }) => {
    // Le serveur de la suite doit retrouver son réseau d'origine.
    const jeton = await request.post('/api/auth/local').then((r) => r.json()).then((j) => j.token).catch(() => null);
    if (jeton) await request.put('/api/instance/reseau', { data: { proxy: '', general: 'systeme', doh: 'non', sources: {} }, headers: { Authorization: `Bearer ${jeton}` } });
});

test('régler un proxy, une source par lui, le DNS chiffré ; le mot de passe ne revient pas', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#hub');
    const carte = page.locator('#reseauCard');
    await expect(carte).toBeVisible();
    await expect(page.getByLabel('Chemin par défaut')).toHaveValue('systeme');

    // Un proxy SOCKS n'est pas pris : le refus s'affiche, rien n'est enregistré.
    await page.getByLabel('Proxy', { exact: true }).fill('socks5://10.0.0.9:1080');
    await carte.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('#reseauErreur')).toContainText('Adresse de proxy invalide');

    await page.getByLabel('Proxy', { exact: true }).fill('http://moi:motsecret@10.0.0.9:3128');
    await page.getByLabel('DNS chiffré').selectOption('quad9');
    await carte.locator('summary', { hasText: 'Par source' }).click();
    const premiere = carte.locator('select[data-source]').first();
    const id = await premiere.getAttribute('data-source');
    await premiere.selectOption('proxy');
    await carte.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('#reseauErreur')).toBeHidden();

    await page.reload();
    await expect(page.getByLabel('Proxy', { exact: true })).toHaveValue('http://moi:%E2%80%A2%E2%80%A2%E2%80%A2%E2%80%A2@10.0.0.9:3128');
    await expect(page.getByLabel('DNS chiffré')).toHaveValue('quad9');
    await expect(carte.locator(`select[data-source="${id}"]`)).toHaveValue('proxy');
    const brut = await page.evaluate(() => window.API.reseau());
    expect(JSON.stringify(brut)).not.toContain('motsecret');

    // Enregistrer sans retaper le mot de passe le garde.
    await carte.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('#reseauErreur')).toBeHidden();
    expect((await page.evaluate(() => window.API.reseau())).proxy).toContain('moi:');
});
