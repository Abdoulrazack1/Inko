// HUB-10 : réinitialiser un réglage, une section ou tout, après aperçu.
// Les réglages du compte de test sont remis à l'origine à la fin.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('un réglage, une section, puis tout, avec la liste avant', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#lecture');
    // Deux réglages de lecture changés : chacun porte un ↺.
    await page.locator('#segMode [data-val="scroll"]').click();
    await page.locator('#segQuality [data-val="saver"]').click();
    await expect(page.locator('.set-raz[data-raz="readMode"]')).toBeVisible();
    await expect(page.locator('.set-raz[data-raz="readingDir"]')).toHaveCount(0);

    // Un réglage.
    await page.locator('.set-raz[data-raz="quality"]').click();
    await expect(page.locator('#segQuality [data-val="high"]')).toHaveClass(/active/);
    await expect(page.locator('.set-raz[data-raz="quality"]')).toHaveCount(0);

    // Une section : la feuille dit ce qui change.
    await page.locator('[data-raz-carte="lecture"]').click();
    const feuille = page.locator('.mh-feuille');
    await expect(feuille.locator('.set-raz-liste li')).toHaveCount(1);
    await expect(feuille.locator('.set-raz-liste li')).toContainText('Mode d\'affichage');
    await expect(feuille.locator('.set-raz-liste li')).toContainText('Défilement');
    await feuille.getByRole('button', { name: 'Réinitialiser' }).click();
    await expect(page.locator('#segMode [data-val="page"]')).toHaveClass(/active/);
    await expect(page.locator('[data-raz-carte="lecture"]')).toBeDisabled();

    // Tout : l'apparence aussi, puis la page se recharge.
    await page.locator('#segDensite [data-val="compact"]').click();
    await page.locator('#btnReglagesRaz').click();
    await expect(feuille.locator('.set-raz-liste')).toContainText('Densité');
    await feuille.getByRole('button', { name: 'Réinitialiser' }).click();
    await page.waitForLoadState('load');
    await expect(page.locator('#segDensite [data-val="confortable"]')).toHaveClass(/active/);
    const hub = await page.evaluate(() => window.API.me.settings());
    expect(hub.densite ?? null).toBeNull();
    expect(hub.readMode ?? null).toBeNull();
});
