// CPT-13 : ajouter une clé d'accès, puis entrer avec elle. L'appareil est
// celui que Chrome sait simuler ; le hub, lui, est le vrai (base d'essai).
// Les clés d'accès refusent les adresses IP : tout se passe sur « localhost ».
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });

const parNom = (baseURL) => baseURL.replace('127.0.0.1', 'localhost');
async function appareil(page, options = {}) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, ...options } });
    return { cdp, authenticatorId };
}

test('ajouter une clé, se connecter avec elle, la renommer, la retirer', async ({ page, baseURL }) => {
    const base = parNom(baseURL);
    const { cdp, authenticatorId } = await appareil(page);
    await passerPremierLancement(page, { consentement: true });
    await page.goto(base + '/parametres.html#cardClesAcces');
    const carte = page.locator('#cardClesAcces');
    await expect(carte.getByRole('button', { name: 'Ajouter une clé d’accès' })).toBeVisible();
    await expect(carte.locator('.ka-cles')).toHaveCount(0);
    await carte.getByRole('button', { name: 'Ajouter une clé d’accès' }).click();
    await expect(carte.locator('.ka-cles li')).toHaveCount(1);
    await expect(carte).toContainText('Pas encore utilisée');
    expect((await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials).toHaveLength(1);
    const axe = await bloquantes(page);
    expect(axe.nombre, axe.rapport).toBe(0);

    // Un même appareil ne garde pas deux clés pour le même compte.
    await carte.getByRole('button', { name: 'Ajouter une clé d’accès' }).click();
    await expect(page.locator('.mh-toast, .toast').filter({ hasText: 'Cet appareil a déjà une clé' }).first()).toBeVisible();

    // Personne de connecté : l'écran propose la clé.
    let ferme = true;
    await page.route(/\/auth\/(local|me)$/, (r) => ferme ? r.fulfill({ status: 401, json: { error: 'Non connecté' } }) : r.continue());
    await page.evaluate(() => { for (const c of ['mh_session', 'inko_profils']) localStorage.removeItem(c); });
    await page.context().clearCookies();
    await page.goto(base + '/connexion.html');
    const bouton = page.getByRole('button', { name: 'Utiliser une clé d’accès' });
    // Le champ de l'adresse la propose aussi : l'appareil simulé répond aussitôt.
    await Promise.race([page.waitForURL(/accueil\.html/), bouton.click({ timeout: 5000 }).catch(() => {})]);
    ferme = false;
    // L'appareil et le clic peuvent répondre tous deux : la seconde ouverture coupe la première,
    // et attendre CETTE navigation échouait. On regarde où la page finit.
    await expect(page).toHaveURL(/accueil\.html/);
    await expect(page.locator('main')).toBeVisible();
    await page.waitForLoadState('load');

    await page.goto(base + '/parametres.html#cardClesAcces');
    await expect(carte).toContainText('Utilisée à l\'instant');
    await carte.getByRole('button', { name: /^Renommer/ }).click();
    await page.locator('.mh-modal-input').fill('Téléphone d’essai');
    await page.getByRole('button', { name: 'Valider' }).click();
    await expect(carte.locator('.ka-cles')).toContainText('Téléphone d’essai');
    await carte.getByRole('button', { name: 'Retirer Téléphone d’essai' }).click();
    await page.locator('.mh-modal').getByRole('button', { name: 'Retirer' }).click();
    await expect(carte.locator('.ka-cles')).toHaveCount(0);
    // L'annonce de la nouvelle clé est arrivée ; elle ne reste pas pour les essais suivants.
    expect((await page.evaluate(() => window.API.notifications.effacer('toutes'))).count).toBeGreaterThan(0);
});

test('sans connexion récente, le mot de passe est demandé avant l’appareil', async ({ page, baseURL }) => {
    await appareil(page);
    await passerPremierLancement(page, { consentement: true });
    const envois = [];
    await page.route(/\/me\/cles-acces$/, (r) => r.fulfill({ json: { cles: [] } }));
    await page.route(/\/me\/cles-acces\/options$/, (r) => {
        const { motDePasse } = r.request().postDataJSON();
        envois.push(motDePasse);
        return r.fulfill({ status: 403, json: motDePasse ? { error: 'Mot de passe incorrect', code: 'MOT_DE_PASSE_FAUX' } : { error: 'Confirme ton mot de passe pour ajouter une clé.', code: 'MOT_DE_PASSE_REQUIS' } });
    });
    await page.goto(parNom(baseURL) + '/parametres.html#cardClesAcces');
    await page.getByRole('button', { name: 'Ajouter une clé d’accès' }).click();
    const f = page.getByRole('dialog', { name: 'Confirme que c’est toi' });
    await expect(f.getByLabel('Mot de passe')).toBeFocused();
    await f.getByLabel('Mot de passe').fill('une phrase');
    await f.getByRole('button', { name: 'Continuer' }).click();
    await expect(page.getByText('Mot de passe incorrect')).toBeVisible();
    expect(envois).toEqual([undefined, 'une phrase']);
});

test('à une adresse IP, la carte dit quoi faire et l’écran de connexion n’en parle pas', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/me\/cles-acces$/, (r) => r.fulfill({ json: { cles: [] } }));
    await page.goto('/parametres.html#cardClesAcces');
    const carte = page.locator('#cardClesAcces');
    await expect(carte).toContainText('ouvre ton hub dans un navigateur, par une adresse en https');
    await expect(carte.getByRole('button')).toHaveCount(0);
    await page.route(/\/auth\/(local|me)$/, (r) => r.fulfill({ status: 401, json: { error: 'Non connecté' } }));
    await page.route(/\/auth\/providers$/, (r) => r.fulfill({ json: { motDePasse: true, clesAcces: true } }));
    await page.evaluate(() => { for (const c of ['mh_session', 'inko_profils']) localStorage.removeItem(c); });
    await page.goto('/connexion.html');
    await expect(page.locator('#cxConnexion')).toBeVisible();
    await expect(page.locator('#cxCle')).toBeHidden();
});
