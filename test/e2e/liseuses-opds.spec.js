// INT-01 : ouvrir l'accès des liseuses depuis Paramètres, lire le catalogue avec
// le jeton obtenu, puis le refermer. Le vrai hub répond : aucune source n'est appelée.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

test('ouvrir l’accès, lire le catalogue, régler, fermer', async ({ page, request }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#cardOpds');
    const carte = page.locator('#cardOpds');
    await expect(carte).toBeVisible();
    // Un accès laissé par un essai précédent : on repart d'un accès fermé.
    if (await carte.getByRole('button', { name: 'Fermer l’accès' }).isVisible()) {
        await carte.getByRole('button', { name: 'Fermer l’accès' }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Fermer l’accès' }).click();
        await expect(carte.getByText('Accès fermé')).toBeVisible();
    }
    const garder = carte.getByRole('checkbox', { name: 'Garder ma page' });
    await expect(garder).toBeHidden();
    await carte.getByRole('button', { name: 'Ouvrir l’accès' }).click();
    await expect(carte.locator('#opdsJeton')).toHaveText(/^[\w-]{32}$/);
    await expect(carte.locator('#opdsAdresse2')).toHaveText(/\/api\/opds\/v2$/);
    await expect(garder).toBeChecked();
    expect((await bloquantes(page)).nombre).toBe(0);

    const nom = await carte.locator('#opdsUtilisateur').textContent(), jeton = await carte.locator('#opdsJeton').textContent();
    const lire = (chemin) => request.get(chemin, { headers: { Authorization: 'Basic ' + Buffer.from(`${nom}:${jeton}`).toString('base64') } });
    const atom = await lire('/api/opds');
    expect(atom.status()).toBe(200);
    for (const t of ['À reprendre', 'Nouveautés', 'Ma bibliothèque', 'Mes fichiers']) expect(await atom.text()).toContain(`<title>${t}</title>`);
    const v2 = await (await lire('/api/opds/v2/rayon/bibliotheque')).json();
    expect(v2.metadata.title).toBe('Ma bibliothèque');

    await Promise.all([page.waitForResponse((r) => r.url().endsWith('/me/opds') && r.request().method() === 'PUT'), garder.uncheck()]);
    await page.reload();
    await expect(carte.getByText('Accès ouvert')).toBeVisible();
    await expect(garder).not.toBeChecked();
    await expect(carte.locator('#opdsJeton'), 'le jeton n’est montré qu’une fois').toBeEmpty();

    await carte.getByRole('button', { name: 'Fermer l’accès' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Fermer l’accès' }).click();
    await expect(carte.getByText('Accès fermé')).toBeVisible();
    expect((await lire('/api/opds')).status()).toBe(401);
});
