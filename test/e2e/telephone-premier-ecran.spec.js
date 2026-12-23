// UXD-04 — les écrans que seul le paquet Android montre : le premier lancement,
// la connexion à un ordinateur, l'annonce « il ne répond pas ». Le paquet est
// construit à part ; ici, la page du dépôt reçoit les deux fichiers qu'il ajoute.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const HUB = 'http://192.168.1.34:8088';

async function ouvrir(page, { theme = 'light', memoire = {} } = {}) {
    await figer(page, theme);
    await page.addInitScript((m) => { for (const k in m) if (localStorage.getItem(k) === null) localStorage.setItem(k, m[k]); }, memoire);
    await page.route('**/bibliotheque.html', async (r) => {
        const rep = await r.fetch();
        const html = (await rep.text())
            .replace('</head>', '<link rel="stylesheet" href="assets/css/hub.css"></head>')
            .replace(/<script src="assets\/js\/api\.js"/, '<script src="assets/js/hub.js"></script>$&');
        await r.fulfill({ response: rep, body: html });
    });
    await page.goto('/bibliotheque.html', { waitUntil: 'domcontentloaded' });
}

async function sansFaute(page) {
    const r = await bloquantes(page);
    expect(r.nombre, r.rapport).toBe(0);
}

for (const theme of ['light', 'dark', 'contrast']) {
    test(`premier lancement en thème ${theme} : l’écran couvre tout, puis laisse lire`, async ({ page }) => {
        await ouvrir(page, { theme });
        const ecran = page.getByRole('dialog', { name: 'Bienvenue dans Inko' });
        await expect(ecran).toBeVisible();
        expect(await ecran.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
        await sansFaute(page);

        await ecran.getByRole('button', { name: 'Connecter un ordinateur' }).click();
        const lier = page.getByRole('dialog', { name: 'Connecter un ordinateur' });
        await expect(lier).toBeVisible();
        await expect(ecran).toHaveCount(0);
        await sansFaute(page);

        // On peut toujours repartir sans ordinateur, et la question ne revient pas.
        await lier.getByRole('button', { name: 'Fermer' }).click();
        await expect(lier).toHaveCount(0);
        await page.reload({ waitUntil: 'load' });
        await page.waitForTimeout(600);
        await expect(page.locator('.hub-plein')).toHaveCount(0);
    });
}

test('connecter un ordinateur : chaque refus dit quoi faire, puis le code relie le téléphone', async ({ page }) => {
    let allume = false;
    await page.route(HUB + '/**', (r) => {
        const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
        if (!allume) return r.abort();
        if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
        if (r.request().url().endsWith('/api/devices/pair')) return r.fulfill({ headers: cors, json: { token: 'jeton-essai', hubId: 'hub-1', user: { username: 'Lecteur' } } });
        return r.fulfill({ headers: cors, json: { version: '2.9.0', hubId: 'hub-1', api: 1, apiMin: 1 } });
    });
    await ouvrir(page, { memoire: { inko_autonome_vu: '1' } });
    await page.evaluate(() => window.INKO_changerHub());
    const lier = page.getByRole('dialog', { name: 'Connecter un ordinateur' }), etat = lier.getByRole('status');

    await lier.getByLabel('Adresse de l’ordinateur').fill('192.168.1.34');
    await lier.getByRole('button', { name: 'Connecter' }).click();
    await expect(etat).toContainText('Pas de réponse à cette adresse');

    allume = true;
    await lier.getByRole('button', { name: 'Connecter' }).click();
    await expect(etat).toContainText('Il manque le code');
    await expect(lier.getByLabel('Code affiché')).toBeFocused();
    await page.keyboard.type('7f3a-92b1');
    await page.keyboard.press('Enter');
    await expect(etat).toContainText('Connecté');
    expect(await page.evaluate(() => [localStorage.getItem('inko_hub_url'), localStorage.getItem('inko_device_token')])).toEqual([HUB, 'jeton-essai']);
});

test('ordinateur éteint : une annonce, et l’app reste utilisable', async ({ page }) => {
    await page.route(HUB + '/**', (r) => r.abort());
    await ouvrir(page, { memoire: { inko_hub_url: HUB, inko_device_token: 'x', inko_autonome_vu: '1' } });
    const annonce = page.locator('#inko-pc-absent');
    await expect(annonce).toContainText('Ton ordinateur ne répond pas (injoignable)');
    await sansFaute(page);
    await annonce.getByRole('button', { name: 'Fermer' }).click();
    await expect(annonce).toHaveCount(0);
    await expect(page.locator('.hub-plein')).toHaveCount(0);
});
