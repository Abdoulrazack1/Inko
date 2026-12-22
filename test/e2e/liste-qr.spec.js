'use strict';
// SOC-03 : « Partager » sur une liste publique montre un QR, le lien en clair
// et sa copie ; la page publique de la liste propose le même QR.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

test.use({ serviceWorkers: 'block' });

test('partager une liste : QR, lien, et QR depuis la page publique', async ({ page, context }) => {
    test.setTimeout(60000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/collections.html');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    // Un compte neuf a un profil privé : sa liste publique ne s'ouvrirait
    // pour personne, et « Partager » demanderait d'abord confirmation. Le
    // profil est rendu public le temps du test, puis remis comme il était.
    const { id, prive } = await page.evaluate(async () => {
        const avant = !!(await API.me.settings())?.privacy?.privateProfile;
        await API.me.saveSettings({ privacy: { privateProfile: false } });
        return { id: (await API.me.createList({ name: 'À montrer', isPublic: true })).id, prive: avant };
    });
    try {
        await page.goto('/collection-detail.html?id=' + id);
        await page.locator('#cdPlus').click();
        await page.getByRole('menuitem', { name: 'Partager' }).click();
        const feuille = page.locator('.pqr');
        await expect(feuille).toBeVisible();
        await expect(feuille.locator('.pqr-texte')).toHaveText('À montrer');
        await expect(feuille.locator('#pqrQr img')).toBeVisible();
        const lien = await feuille.locator('#pqrLien').inputValue();
        expect(lien).toMatch(new RegExp(`/liste\\.html\\?id=${id}$`));
        await page.getByRole('button', { name: 'Copier le lien' }).click();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(lien);
        await page.getByRole('button', { name: 'Fermer' }).click();
        await expect(feuille).toHaveCount(0);

        await page.goto(lien);
        await page.locator('#plQr').click();
        await expect(page.locator('#pqrQr img')).toBeVisible();
        await expect(page.locator('#pqrLien')).toHaveValue(lien);
    } finally {
        await page.evaluate(async ([x, p]) => {
            await API.me.deleteList(x);
            await API.me.saveSettings({ privacy: { privateProfile: p } });
        }, [id, prive]);
    }
});
