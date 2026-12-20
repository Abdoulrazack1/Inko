// CPT-12 : activer la double authentification dans les paramètres, puis
// se connecter avec le code. Le hub est simulé : rien n'est écrit.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const CODES = ['abcde-fghjk', 'mnpqr-stuvw', 'xyz23-45678', 'aaaaa-bbbbb', 'ccccc-ddddd', 'eeeee-fffff', 'ggggg-hhhhh', 'jjjjj-kkkkk', 'mmmmm-nnnnn', 'ppppp-qqqqq'];

test('activer : QR code, clé à recopier, premier code, codes de secours', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    let actif = false;
    const recus = [];
    await page.route(/\/me\/2fa$/, (r) => r.fulfill({ json: { actif, codesRestants: actif ? 10 : 0 } }));
    await page.route(/\/me\/2fa\/preparer$/, (r) => r.fulfill({ json: { secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', uri: 'otpauth://totp/Inko:Essai?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Inko' } }));
    await page.route(/\/me\/2fa\/activer$/, (r) => {
        const { code } = r.request().postDataJSON();
        recus.push(code);
        if (code !== '123456') return r.fulfill({ status: 400, json: { error: 'Ce code ne convient pas. Vérifie l’heure du téléphone.', code: 'TOTP_INVALIDE' } });
        actif = true;
        return r.fulfill({ json: { actif: true, codes: CODES } });
    });
    await page.goto('/parametres.html#cardDoubleAuth');
    const carte = page.locator('#cardDoubleAuth');
    await expect(carte).toBeVisible();
    await expect(carte).toContainText('Inactive');
    await carte.getByRole('button', { name: 'Activer' }).click();
    await expect(carte.locator('#daQr img')).toHaveAttribute('alt', /QR code/);
    await expect(carte.locator('.da-cle')).toHaveText('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP');
    const champ = carte.getByLabel('Le code à six chiffres affiché');
    await expect(champ).toBeFocused();
    await champ.fill('000000');
    await carte.getByRole('button', { name: 'Activer' }).click();
    await expect(carte.locator('.da-erreur')).toContainText('Ce code ne convient pas');
    await champ.fill('123 456');
    await carte.getByRole('button', { name: 'Activer' }).click();
    await expect(carte.locator('.da-liste li')).toHaveCount(10);
    expect(recus).toEqual(['000000', '123456']);
    await carte.getByRole('button', { name: 'C’est noté' }).click();
    await expect(carte).toContainText('10 codes de secours restants');
});

test('se connecter : le champ du code apparaît quand le compte le demande', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const envois = [];
    await page.route(/\/auth\/login$/, (r) => {
        const b = r.request().postDataJSON();
        envois.push(b);
        if (!b.code) return r.fulfill({ status: 401, json: { error: 'Entre le code de ton application d’authentification.', code: 'TOTP_REQUIS' } });
        return r.fulfill({ status: 401, json: { error: 'Ce code ne convient pas. Vérifie l’heure du téléphone, ou utilise un code de secours.', code: 'TOTP_INVALIDE' } });
    });
    // Personne de connecté : ni connexion automatique, ni session.
    await page.route(/\/auth\/(local|me)$/, (r) => r.fulfill({ status: 401, json: { error: 'Non connecté' } }));
    await page.goto('/connexion.html');
    const form = page.locator('#cxConnexion');
    await expect(form.locator('#cxCodeLigne')).toBeHidden();
    await form.getByLabel('Adresse e-mail').fill('lectrice@exemple.test');
    await form.getByLabel('Mot de passe', { exact: true }).fill('une phrase de passe');
    await form.getByRole('button', { name: 'Se connecter' }).click();
    await expect(form.locator('.cx-erreur')).toContainText('Entre le code');
    const code = form.getByLabel('Code de double authentification');
    await expect(code).toBeVisible();
    await expect(code).toBeFocused();
    await code.fill('654321');
    await form.getByRole('button', { name: 'Se connecter' }).click();
    await expect(form.locator('.cx-erreur')).toContainText('code de secours');
    expect(envois.map((e) => e.code)).toEqual([undefined, '654321']);
});
