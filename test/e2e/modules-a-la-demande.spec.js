// ARC-06 — trois commandes qui ne faisaient RIEN, sans erreur : le module
// qu'elles appelaient n'était pas chargé par la page, et `MH?.x` l'avalait.
// scripts-ci/qualite/verifier-globales.js cherche ce défaut dans le code ; ici, on
// vérifie que les commandes répondent.
'use strict';
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

test.beforeEach(async ({ page }) => { await passerPremierLancement(page, { consentement: true }); });

test('la télécommande s’ouvre depuis une page sans feuille montante', async ({ page }) => {
    await page.goto('/profil.html');
    await page.waitForFunction(() => window.MH?.ouvrirTelecommande && window.API?.isLoggedIn?.());
    await page.evaluate(() => { window.MH.ouvrirTelecommande(); });
    await expect(page.locator('.mh-tc')).toBeVisible();
});

test('un fichier local affiche ses messages', async ({ page }) => {
    await page.goto('/localreader.html');
    await page.evaluate(() => window.MH.toast('Rien à lire dans ce chapitre'));
    await expect(page.getByRole('alert')).toHaveText('Rien à lire dans ce chapitre');
});

test.describe('au doigt', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } });
    test('le réglage « Mode une main » est proposé, et il s’enregistre', async ({ page }) => {
        await page.goto('/parametres.html');
        const ligne = page.locator('#rowUneMain');
        await expect(ligne).not.toHaveAttribute('hidden', /.*/);
        await page.evaluate(() => document.getElementById('chkUneMain').click());
        expect(await page.evaluate(() => window.MH.uneMain.arme())).toBe(true);
        await page.evaluate(() => document.getElementById('chkUneMain').click());
        expect(await page.evaluate(() => window.MH.uneMain.arme())).toBe(false);
    });
});
