// HUB-02 : le centre d'aide dans l'application.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });

test('les sujets, la recherche sans accents, et rien trouvé', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/aide.html');
    const sujets = page.locator('.ai-sujet');
    await expect(sujets.first()).toBeVisible();
    const total = await sujets.count();
    expect(total).toBeGreaterThan(4);
    await expect(page.locator('#aiSommaire li')).toHaveCount(total);
    await expect(page.locator('.ai-sujet pre').first()).toBeAttached();

    await page.getByLabel('Chercher dans l’aide').fill('TELEPHONE rattrape');
    await expect(page.locator('.ai-sujet:not([hidden])')).toHaveCount(1);
    await expect(page.locator('.ai-sujet:not([hidden]) h2')).toHaveText('Connecter mon téléphone au PC');
    await expect(page.locator('#aiCompte')).toHaveText(`1 sujet sur ${total}`);
    await expect(page).toHaveURL(/q=TELEPHONE/);

    await page.getByLabel('Chercher dans l’aide').fill('zzzintrouvable');
    await expect(page.locator('.ai-sujet:not([hidden])')).toHaveCount(0);
    await expect(page.locator('#aiVide')).toContainText('Rien sur « zzzintrouvable » dans l’aide');
    await page.locator('#aiVide').getByRole('button', { name: 'Tout afficher' }).click();
    await expect(page.locator('.ai-sujet:not([hidden])')).toHaveCount(total);
    await expect(page.getByLabel('Chercher dans l’aide')).toBeFocused();
});

test('un lien vers un sujet, et une recherche dans l’adresse', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/aide.html?q=sauvegarde#sauvegarder-et-restaurer');
    await expect(page.locator('#sauvegarder-et-restaurer')).toBeFocused();
    await expect(page.getByLabel('Chercher dans l’aide')).toHaveValue('sauvegarde');
});

test('copier mon diagnostic, ou le voir si la copie est refusée', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/aide.html');
    await page.getByRole('button', { name: 'Copier mon diagnostic' }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('── Inko · diagnostic ──');

    const voir = page.getByRole('button', { name: 'Voir le diagnostic' });
    await voir.click();
    await expect(page.locator('#aiDiagSortie')).toContainText('Mode');
    await expect(page.locator('#aiDiagVoir')).toHaveAttribute('aria-expanded', 'true');
    await page.locator('#aiDiagVoir').click();
    await expect(page.locator('#aiDiagSortie')).toBeHidden();

    await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('refus')); });
    await page.getByRole('button', { name: 'Copier mon diagnostic' }).click();
    await expect(page.locator('#aiDiagSortie')).toBeVisible();
    expect(await page.evaluate(() => String(getSelection()))).toContain('Inko · diagnostic');
});

test('les paramètres, le pied de page et le fil y mènent', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#aide');
    await expect(page.getByRole('link', { name: 'Ouvrir l’aide' })).toHaveAttribute('href', 'aide.html');
    await expect(page.locator('footer').getByRole('link', { name: 'Centre d’aide' })).toHaveAttribute('href', 'aide.html');
    await page.goto('/aide.html');
    expect(await page.locator('nav.mh-ariane li').allInnerTexts()).toEqual(['Accueil', 'Profil', 'Paramètres', 'Centre d’aide']);
});
