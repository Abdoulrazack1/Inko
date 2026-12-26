// HUB-02 : le centre d'aide dans l'application.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });

test('les thèmes, la recherche sans accents, et rien trouvé', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/aide.html');
    await expect(page.getByRole('heading', { name: 'Romans', level: 2 })).toBeVisible();
    // Neuf thèmes, chacun avec ses premiers sujets et la suite d'un geste.
    await expect(page.locator('.ai-theme')).toHaveCount(9);
    await expect(page.locator('.ai-debut a')).toHaveCount(4);
    await page.getByRole('link', { name: /^Voir les \d+ sujets$/ }).nth(1).click();
    await expect(page).toHaveURL(/#theme-romans$/);
    await expect(page).toHaveTitle('Inko — Romans');
    await expect(page.locator('#aiTitre')).toBeFocused();
    expect(await page.locator('.ai-reponses li').count()).toBeGreaterThan(8);
    await page.goBack();
    await expect(page.locator('.ai-theme')).toHaveCount(9);

    const champ = page.getByLabel('Chercher dans l’aide');
    await champ.fill('TELEPHONE rattrape');
    const reponses = page.locator('.ai-reponses a');
    await expect(reponses).toHaveCount(1);
    await expect(reponses.locator('b')).toHaveText('Connecter mon téléphone au PC');
    await expect(reponses.locator('mark').first()).toHaveText('téléphone');
    await expect(page.locator('#aiCompte')).toHaveText('1 sujet pour « TELEPHONE rattrape »');
    await expect(page).toHaveURL(/q=TELEPHONE/);

    await champ.fill('zzzintrouvable');
    await expect(reponses).toHaveCount(0);
    await expect(page.locator('#aiVue')).toContainText('Rien sur « zzzintrouvable » dans l’aide');
    await page.locator('#aiVue').getByRole('button', { name: 'Tout afficher' }).click();
    await expect(page.getByRole('heading', { name: 'Romans', level: 2 })).toBeVisible();
    await expect(champ).toBeFocused();
});

test('un sujet s’ouvre seul, en haut ; Retour ramène à la recherche', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/aide.html?q=sauvegarde');
    const reponse = page.locator('.ai-reponses a', { hasText: 'Sauvegarder et restaurer' });
    await reponse.click();
    await expect(page.locator('.ai-sujet')).toHaveCount(1);
    await expect(page.locator('#aiTitre')).toBeFocused();
    await expect(page.locator('#aiTitre')).toBeInViewport();
    await expect(page).toHaveTitle('Inko — Sauvegarder et restaurer');
    await expect(page.locator('.ai-voisins [aria-current]')).toHaveText('Sauvegarder et restaurer');
    // Du même thème, le sujet suivant est à un geste ; Retour y ramène.
    await page.getByRole('link', { name: /^Sujet suivant/ }).click();
    await expect(page.locator('#aiTitre')).toHaveText('Changer d\'appareil');
    await page.goBack();
    await expect(page.locator('#aiTitre')).toHaveText('Sauvegarder et restaurer');
    await page.goBack();
    await expect(reponse).toBeVisible();
    await expect(page.getByLabel('Chercher dans l’aide')).toHaveValue('sauvegarde');
    await page.goForward();
    await page.getByRole('link', { name: 'Tous les sujets' }).click();
    await expect(page.locator('.ai-theme')).not.toHaveCount(0);
    await expect(page).toHaveURL(/aide\.html$/);
});

test('un lien direct vers un sujet ; au téléphone, un thème s’ouvre seul', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/aide.html#sauvegarder-et-restaurer');
    await expect(page.locator('#aiTitre')).toHaveText('Sauvegarder et restaurer');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/aide.html');
    const lien = page.getByRole('link', { name: /^Changer la voix/ });
    await expect(lien).toBeHidden();
    await page.locator('.ai-theme-tete', { hasText: 'Romans' }).click();
    await expect(page.locator('.appbar-titre')).toHaveText('Romans');
    await expect(lien).toBeVisible();
    expect((await lien.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await lien.click();
    await expect(page.locator('.appbar-titre')).toHaveText(/^Changer la voix/);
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

test('en anglais, l’aide est en anglais, sous les mêmes adresses ; en espagnol aussi', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/aide.html?langue=en#connecter-mon-telephone-au-pc');
    await expect(page.locator('#aiTitre')).toHaveText('Connect my phone to the PC');
    await expect(page.locator('.ai-texte')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.ai-texte')).toContainText('Settings › Devices › Connect a device');
    await expect(page.locator('.ai-du-theme')).toHaveText('Devices and backups');
    await page.goto('/aide.html?langue=en&q=controller');
    await expect(page.locator('.ai-reponses b').first()).toHaveText('Read with a controller or a remote');
    await page.goto('/aide.html?langue=es');
    await expect(page.locator('.ai-debut b').first()).toHaveText('Connect my phone to the PC');
});

test('sans l’aide anglaise, le français plutôt que rien', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route('**/assets/aide.en.json', (r) => r.fulfill({ status: 503, body: '' }));
    await page.goto('/aide.html?langue=en#connecter-mon-telephone-au-pc');
    await expect(page.locator('#aiTitre')).toHaveText('Connecter mon téléphone au PC');
    await expect(page.locator('.ai-texte')).toHaveAttribute('lang', 'fr');
});
