// CNF-10 : le hub ouvre les mêmes pages en https, sur le même port.
'use strict';
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

test.use({ ignoreHTTPSErrors: true });   // son certificat est à lui : le navigateur prévient, le téléphone l'épingle

test('une page entière en https, et le QR porte la clé du hub', async ({ page, baseURL }) => {
    const chiffree = String(baseURL).replace(/^http:/, 'https:');
    const rates = [];
    page.on('response', (r) => { if (r.url().startsWith(chiffree) && r.status() >= 400) rates.push(r.status() + ' ' + r.url()); });
    page.on('requestfailed', (r) => { if (r.url().startsWith('http:')) rates.push('en clair ' + r.url()); });
    await passerPremierLancement(page, { consentement: true });
    const rep = await page.goto(chiffree + '/parametres.html');
    expect(rep?.headers()['strict-transport-security']).toBeUndefined();
    await expect(page.locator('[data-appairer]')).toBeAttached();
    const { sante, code } = await page.evaluate(async () => ({
        sante: await (await fetch('/api/health')).json(),
        code: await /** @type {any} */ (window).API.devices.emettreCode(),
    }));
    expect(sante.cle).toMatch(/^[\w-]{43}$/);
    expect(JSON.parse(code.qr).cle).toBe(sante.cle);
    expect(rates).toEqual([]);
});
