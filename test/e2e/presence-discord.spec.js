// INT-08 : la carte « Présence Discord », face à un hub simulé (le vrai lien est essayé côté serveur).
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });

test('coller l’identifiant, allumer, essayer ; une erreur dit quoi corriger', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    let etat = { actif: false, application: '', titre: true, autreCompte: false, relie: false }, ouvert = false;
    const envois = [];
    await page.route(/\/api\/app\/discord$/, (r) => {
        if (r.request().method() !== 'PUT') return r.fulfill({ json: etat });
        const c = r.request().postDataJSON();
        envois.push(c);
        if (c.application && !/^\d{17,20}$/.test(c.application)) return r.fulfill({ status: 400, json: { error: 'Cet identifiant n’est pas valide : c’est une suite de 17 à 20 chiffres.' } });
        if (c.actif && !c.application) return r.fulfill({ status: 400, json: { error: 'Colle d’abord l’identifiant de ton application Discord.' } });
        etat = { ...etat, actif: c.actif, application: c.application, titre: c.titre };
        return r.fulfill({ json: etat });
    });
    await page.route(/\/api\/app\/discord\/essai$/, (r) => (ouvert ? r.fulfill({ json: { compte: 'La Lectrice' } }) : r.fulfill({ status: 409, json: { error: 'Discord n’est pas ouvert sur cet ordinateur.' } })));
    await page.goto('/parametres.html#hub');
    const carte = page.locator('#cardDiscord');
    await expect(carte).toBeVisible();
    await expect(carte.getByRole('button', { name: 'Essayer' })).toBeDisabled();

    const montrer = carte.getByRole('checkbox', { name: 'Montrer ce que je lis' });
    await montrer.click();
    await expect(page.locator('#mh-toasts')).toContainText('Colle d’abord l’identifiant');
    await expect(montrer).not.toBeChecked();
    const champ = carte.getByLabel('Identifiant de l’application');
    await expect(champ).toBeFocused();
    await champ.fill('inko');
    await champ.press('Tab');
    await expect(champ).toHaveAttribute('aria-invalid', 'true');
    await champ.fill('123456789012345678');
    await expect(champ).not.toHaveAttribute('aria-invalid', 'true');
    await champ.press('Tab');
    await expect(page.locator('#mh-toasts')).toContainText('Identifiant enregistré');
    await montrer.click();
    await expect(page.locator('#mh-toasts')).toContainText('Discord montrera ta prochaine lecture');
    await carte.getByRole('checkbox', { name: 'Donner le titre' }).click();
    await expect.poll(() => envois.at(-1)).toEqual({ actif: true, application: '123456789012345678', titre: false, langue: 'fr' });

    await carte.getByRole('button', { name: 'Essayer' }).click();
    await expect(carte.getByRole('status')).toHaveText('Discord n’est pas ouvert sur cet ordinateur.');
    ouvert = true;
    await carte.getByRole('button', { name: 'Essayer' }).click();
    await expect(carte.getByRole('status')).toContainText('Relié au compte La Lectrice.');
    if (process.env.INKO_CAPTURE) await carte.screenshot({ path: process.env.INKO_CAPTURE });
    const axe = await bloquantes(page);
    expect(axe.nombre, axe.rapport).toBe(0);
});

test('sans être administrateur, la carte ne paraît pas', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/app\/discord$/, (r) => r.fulfill({ status: 403, json: { error: 'Réservé à l’administrateur' } }));
    await page.goto('/parametres.html#hub');
    await expect(page.locator('#cardHomeAssistant')).toBeVisible();
    await expect(page.locator('#cardDiscord')).toBeHidden();
});
