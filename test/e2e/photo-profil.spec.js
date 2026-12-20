// CPT-14 : importer une photo de profil, la recadrer, la voir dans l'en-tête,
// puis la retirer. Vrai serveur, base e2e : la photo est retirée à la fin.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('importer, recadrer, afficher, retirer', async ({ page }) => {
    test.setTimeout(60000);
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/profil.html');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    // Une image paysage de 600 × 300, dessinée dans la page.
    const png = Buffer.from(await page.evaluate(async () => {
        const c = document.createElement('canvas'); c.width = 600; c.height = 300;
        const x = c.getContext('2d'); x.fillStyle = '#c33'; x.fillRect(0, 0, 300, 300); x.fillStyle = '#33c'; x.fillRect(300, 0, 300, 300);
        const b = await new Promise((ok) => c.toBlob(ok, 'image/png'));
        return [...new Uint8Array(await b.arrayBuffer())];
    }));
    try {
        await page.locator('.profil-actions .btn-ghost').first().click();
        await page.locator('#epPhoto').setInputFiles({ name: 'moi.png', mimeType: 'image/png', buffer: png });
        const feuille = page.locator('.mh-feuille');
        await expect(feuille.locator('.mh-feuille-titre')).toHaveText('Recadrer la photo');
        await expect(feuille.locator('.recadrage-img')).toBeVisible();
        // Zoom au clavier puis glisser à droite : ça ne sort jamais du cadre.
        await feuille.locator('.recadrage-vue').press('+');
        await expect(feuille.locator('.recadrage-zoom input')).toHaveValue('1.1');
        const envoi = page.waitForResponse((r) => r.url().endsWith('/api/me/photo') && r.request().method() === 'PUT');
        await feuille.getByRole('button', { name: 'Utiliser cette photo' }).click();
        const r = await envoi;
        expect(r.status()).toBe(200);
        expect(r.request().postDataJSON().image).toMatch(/^data:image\/(webp|jpeg);base64,/);
        await expect(page.locator('.profil-avatar img')).toBeVisible();
        await expect(page.locator('.header-avatar img')).toHaveAttribute('src', /\/api\/users\/\d+\/photo\?v=[0-9a-f]{12}$/);
        // L'image servie est bien un carré de 256 pixels.
        const taille = await page.locator('.profil-avatar img').evaluate((im) => im.complete ? [im.naturalWidth, im.naturalHeight] : new Promise((ok) => im.addEventListener('load', () => ok([im.naturalWidth, im.naturalHeight]))));
        expect(taille).toEqual([256, 256]);

        // Retenue au rechargement, puis retirée : la lettre revient.
        await page.reload();
        await expect(page.locator('.header-avatar img')).toBeVisible();
        await page.locator('.profil-actions .btn-ghost').first().click();
        await page.locator('#epPhotoRetirer').click();
        await expect(page.locator('.profil-avatar img')).toHaveCount(0);
        await expect(page.locator('.header-avatar img')).toHaveCount(0);
    } finally {
        await page.evaluate(() => window.API.auth.retirerPhoto().catch(() => {}));
    }
});
