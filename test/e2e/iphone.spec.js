// PLT-10 : sur un iPhone, Inko dit une fois comment se poser sur l'écran
// d'accueil, et le mode d'emploi reste dans les Paramètres.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({
    serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
});

test('proposé à la deuxième ouverture, une seule fois', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/accueil.html');
    await page.waitForFunction(() => !!window.MH?.iphone);
    await page.waitForTimeout(2800);
    await expect(page.locator('#iphoneInstaller')).toHaveCount(0);

    await page.evaluate(() => sessionStorage.removeItem('inko_iphone_vu'));
    await page.reload();
    await page.locator('#iphoneInstaller').getByRole('button', { name: 'Voir comment' }).click();
    const feuille = page.locator('.mh-feuille');
    await expect(feuille.locator('.ip-etapes li')).toHaveCount(3);
    await feuille.getByRole('button', { name: 'Compris' }).click();

    await page.evaluate(() => sessionStorage.removeItem('inko_iphone_vu'));
    await page.reload();
    await page.waitForFunction(() => !!window.MH?.iphone);
    await page.waitForTimeout(2800);
    await expect(page.locator('#iphoneInstaller')).toHaveCount(0);
});

test('dans les Paramètres, et l’icône ne laisse pas de coins noirs', async ({ page, request }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#appareils');
    await page.waitForFunction(() => !!window.MH?.iphone);
    await expect(page.locator('#rowIphone')).not.toHaveAttribute('hidden', /.*/);
    const r = await request.get('/assets/img/icon-180.png');
    expect(r.headers()['content-type']).toContain('image/png');
    await page.goto('/accueil.html');
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/assets/img/icon-180.png');
    const coin = await page.evaluate(async () => {
        const im = new Image(); im.src = '/assets/img/icon-180.png'; await im.decode();
        const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
        const x = c.getContext('2d'); x.drawImage(im, 0, 0);
        return [im.width, x.getImageData(0, 0, 1, 1).data[3]];
    });
    expect(coin).toEqual([180, 255]);
});
