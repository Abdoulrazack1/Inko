// UXD-94 : la connexion et les pages d'un seul message (introuvable, hors
// ligne, retour d'un service). Lisibles, et utiles sans rien d'autre autour.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });

/** Un visiteur : ce poste ne se connecte pas tout seul. */
async function visiteur(page, theme) {
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript((t) => { localStorage.setItem('mh_prefs', JSON.stringify({ theme: t })); localStorage.removeItem('mh_user'); }, theme);
    await page.route(/\/api\/auth\/(local|me|refresh)$/, (r) => r.fulfill({ status: 401, json: { error: 'x' } }));
}

test('connexion : l’œil montre le mot de passe, et l’envoi le recache', async ({ page }) => {
    await visiteur(page, 'light');
    let envoye = null;
    await page.route(/\/api\/auth\/login$/, (r) => { envoye = r.request().postDataJSON(); return r.fulfill({ status: 401, json: { error: 'Identifiants incorrects' } }); });
    await page.goto('/connexion.html');
    const form = page.locator('#cxConnexion'), champ = form.getByLabel('Mot de passe', { exact: true });
    await form.getByLabel('Adresse e-mail').fill('lina@exemple.test');
    await champ.fill('motdepasse-essai');
    const oeil = form.getByRole('button', { name: 'Afficher le mot de passe' });
    await expect(champ).toHaveAttribute('type', 'password');
    await oeil.click();
    await expect(champ).toHaveAttribute('type', 'text');
    await expect(oeil).toHaveAttribute('aria-pressed', 'true');
    await expect(champ).toBeFocused();
    await form.getByRole('button', { name: 'Se connecter' }).click();
    await expect(form.locator('.cx-erreur')).toHaveText('Identifiants incorrects');
    await expect(champ).toHaveAttribute('type', 'password');
    expect(envoye.password).toBe('motdepasse-essai');
});

test('le lien reçu par e-mail ne redemande pas le code qu’il contient', async ({ page }) => {
    await visiteur(page, 'light');
    await page.goto('/connexion.html?reset=abc123&email=lina%40exemple.test');
    await expect(page.locator('h1')).toHaveText('Nouveau mot de passe');
    await expect(page.getByLabel('Code reçu')).toBeHidden();
    await expect(page.locator('#cxReinit').getByLabel('Adresse e-mail')).toHaveValue('lina@exemple.test');
});

for (const theme of ['light', 'dark', 'contrast']) test(`rien d’illisible, et rien ne déborde au téléphone (${theme})`, async ({ page }) => {
    await visiteur(page, theme);
    for (const [adresse, titre] of [['/connexion.html', 'Connexion'], ['/serie/one-piece', 'Page introuvable'], ['/offline.html', 'Tu es hors ligne'], ['/suivi-retour.html?error=refus', 'Connexion annulée']]) {
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.goto(adresse);
        await expect(page.locator('h1')).toHaveText(titre);
        await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
        for (const largeur of [1280, 360]) {
            await page.setViewportSize({ width: largeur, height: 780 });
            const { nombre, rapport } = await bloquantes(page);
            expect(nombre, `${adresse} à ${largeur} px\n${rapport}`).toBe(0);
            expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), adresse).toBeLessThanOrEqual(0);
        }
    }
});

test('page introuvable : l’adresse demandée est déjà dans le champ', async ({ page }) => {
    await visiteur(page, 'light');
    await page.goto('/serie/one-piece');
    await expect(page.getByLabel('Chercher une série')).toHaveValue('one piece');
    await expect(page.getByRole('link', { name: 'Accueil' })).toHaveAttribute('href', '/accueil.html');
});
