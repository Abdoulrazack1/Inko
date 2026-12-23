// CPT-17 : se connecter avec le fournisseur d'identité du foyer. Le hub est le
// vrai (base d'essai), le fournisseur un petit serveur qui applique la norme.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
const { fauxFournisseur } = require('../helpers/faux-fournisseur');
test.use({ serviceWorkers: 'block' });
test.describe.configure({ mode: 'serial' });

let F;
test.beforeAll(async () => {
    F = await fauxFournisseur({ profil: { sub: 'e2e-1', email: 'oidc@exemple.test', email_verified: true, preferred_username: 'Essai Foyer' } });
    F.connexion = true;   // une page où l'on clique, comme chez un vrai
});
test.afterAll(async ({ browser, baseURL }) => {
    // Même après un échec, le hub d'essai ne garde pas ce fournisseur.
    const page = await browser.newPage({ baseURL });
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html');
    await page.evaluate(async () => { await window.API.ready; await window.API.me.oidcArreter(); });
    await page.close();
    await F.fermer();
});

/** Personne de connecté : l'ordinateur du hub se connecte tout seul, sinon. */
async function sansSession(page) {
    await page.route(/\/auth\/local$/, (r) => r.fulfill({ status: 401, json: { error: 'Non connecté' } }));
    await page.evaluate(() => { for (const c of ['mh_session', 'inko_profils']) localStorage.removeItem(c); });
    await page.context().clearCookies();
}

test('l’administrateur règle le fournisseur : une faute se voit, un bon réglage aussi', async ({ page, baseURL }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#cardOidcHub');
    const carte = page.locator('#cardOidcHub');
    await expect(carte.getByLabel('1. Chez lui, crée un client avec cette adresse de retour')).toHaveValue(baseURL.replace(/\/$/, '') + '/api/auth/oidc/retour');
    await carte.getByLabel('2. Son adresse').fill(F.emetteur + '/faux');
    await carte.getByLabel('3. L’identifiant du client').fill('inko');
    await carte.getByLabel('4. Le secret du client').fill(F.secret);
    await carte.getByLabel('Nom sur le bouton (facultatif)').fill('Maison');
    await carte.getByRole('button', { name: 'Vérifier et enregistrer' }).click();
    await expect(carte.getByRole('alert')).toContainText('a répondu 404');
    await carte.getByLabel('2. Son adresse').fill(F.emetteur);
    await carte.getByRole('button', { name: 'Vérifier et enregistrer' }).click();
    await expect(carte.locator('#oidcEtat')).toContainText('En service');
    await expect(carte.getByRole('alert')).toBeHidden();
    await expect(carte.getByLabel('4. Le secret du client')).toHaveValue('');
    const axe = await bloquantes(page);
    expect(axe.nombre, axe.rapport).toBe(0);
    if (process.env.INKO_CAPTURE) await carte.screenshot({ path: process.env.INKO_CAPTURE });
});

test('se connecter : on part, on accepte, on revient là où l’on allait', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/connexion.html');
    await sansSession(page);
    await page.goto('/connexion.html?retour=' + encodeURIComponent('stats.html'));
    await page.getByRole('button', { name: 'Se connecter avec Maison' }).click();
    await page.getByRole('link', { name: 'Autoriser Inko' }).click();
    await page.waitForURL(/\/stats\.html/);
    expect(await page.evaluate(() => window.API.user.username)).toBe('Essai Foyer');
    expect(page.url()).not.toContain('oidc');

    // Le compte sait à qui il est relié. Puis il disparaît avec l'essai.
    await page.goto('/parametres.html#cardOidc');
    await expect(page.locator('#cardOidc')).toContainText('oidc@exemple.test');
    await expect(page.locator('#cardOidc h2')).toHaveText('Connexion avec Maison');
    await expect(page.locator('#cardOidcHub')).toBeHidden();
});

test('un refus se lit sur l’écran de connexion, et le second code est demandé', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/connexion.html');
    await sansSession(page);
    F.refuse = true;
    await page.goto('/connexion.html');
    await page.getByRole('button', { name: 'Se connecter avec Maison' }).click();
    await page.getByRole('link', { name: 'Autoriser Inko' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'a refusé l’accès à Inko' })).toBeVisible();
    await expect(page.locator('#cxConnexion')).toBeVisible();
    expect(page.url()).not.toContain('oidc');
    F.refuse = false;

    const codes = [];
    await page.route(/\/auth\/oidc\/terminer$/, (r) => {
        const { code } = r.request().postDataJSON(); codes.push(code);
        return code === '123456' ? r.continue({ postData: '{}' }) : r.fulfill({ status: 401, json: { error: 'Entre le code de ton application d’authentification.', code: 'TOTP_REQUIS' } });
    });
    await page.getByRole('button', { name: 'Se connecter avec Maison' }).click();
    await page.getByRole('link', { name: 'Autoriser Inko' }).click();
    await expect(page.getByRole('heading', { name: 'Encore une étape' })).toBeVisible();
    await page.getByLabel('Code de double authentification').last().fill('123456');
    await page.locator('#cxOidcCode').getByRole('button', { name: 'Continuer' }).click();
    await page.waitForURL(/accueil\.html/);
    expect(codes).toEqual([undefined, '123456']);
    // Le compte d'essai s'en va.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    expect(await page.evaluate(async () => { await window.API.me.oidcDelier(); return window.API.user.username; })).toBe('Essai Foyer');
});

test('relier son compte, le délier, puis arrêter le fournisseur', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    F.profil = { sub: 'e2e-2', email: 'ailleurs@exemple.test', email_verified: false };
    await page.goto('/parametres.html#cardOidc');
    const carte = page.locator('#cardOidc');
    await carte.getByRole('button', { name: 'Relier mon compte' }).click();
    await page.getByRole('link', { name: 'Autoriser Inko' }).click();
    await page.waitForURL(/parametres\.html/);
    await expect(carte).toContainText('ailleurs@exemple.test');
    expect(page.url()).not.toContain('oidc=');
    await carte.getByRole('button', { name: 'Délier' }).click();
    await page.locator('.mh-modal').getByRole('button', { name: 'Délier' }).click();
    await expect(carte.getByRole('button', { name: 'Relier mon compte' })).toBeVisible();
    await page.goto('/parametres.html#cardOidcHub');
    await page.locator('#oidcArreter').click();
    await page.locator('.mh-modal').getByRole('button', { name: 'Arrêter' }).click();
    await expect(page.locator('#oidcEtat')).toHaveText('Pas encore réglé.');
    await expect(carte).toBeHidden();
    await page.evaluate(() => window.API.notifications.effacer('toutes'));
});
