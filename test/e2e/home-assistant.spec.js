// INT-09 : préparer Home Assistant, lire les compteurs avec ce qu'on a copié, couper.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });

test.afterEach(async ({ page }) => {
    // Aucun jeton d'essai ne reste, même après un échec.
    await page.evaluate(async () => {
        for (const j of (await window.API.me.jetonsApi().catch(() => [])) || []) {
            if (j.nom === 'Home Assistant') await window.API.me.revoquerJetonApi(j.id).catch(() => {});
        }
    }).catch(() => {});
});

test('un bouton, trois morceaux à coller, et le lien se coupe avec le jeton', async ({ page, request }) => {
    test.setTimeout(60000);
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#hub');
    const carte = page.locator('#cardHomeAssistant');
    await expect(carte).toContainText('Pas encore relié');
    await expect(carte.locator('#haFiche')).toBeHidden();
    await carte.getByRole('button', { name: 'Préparer' }).click();
    await expect(carte.locator('#haFiche')).toBeVisible();
    await expect(carte).toContainText('En attente de Home Assistant');
    await expect(page.locator('.jeton-ligne', { hasText: 'Home Assistant' })).toContainText('Lecture seule · sans échéance');

    // Ce qu'on copie est ce qui marche : le secret du premier bloc ouvre l'adresse du second.
    await carte.getByRole('button', { name: 'Copier : Le secret' }).click();
    const secret = await page.evaluate(() => navigator.clipboard.readText());
    const jeton = secret.match(/^inko_jeton: "(Bearer inko_pat_[\w-]+)"\n$/)[1];
    await carte.getByRole('button', { name: 'Copier : Les capteurs' }).click();
    const yaml = await page.evaluate(() => navigator.clipboard.readText());
    const chemin = new URL(yaml.match(/resource: "([^"]+)"/)[1]).pathname;
    const r = await request.get(chemin, { headers: { Authorization: jeton } });
    expect(r.status()).toBe(200);
    expect(Object.keys(await r.json()).sort()).toEqual(['chapitresAujourdhui', 'enLecture', 'joursDAffilee', 'minutesAujourdhui', 'nonLus', 'seriesAvecNonLus']);
    const axe = await bloquantes(page);
    expect(axe.nombre, axe.rapport).toBe(0);
    // Lu une fois : la carte le dit.
    await page.reload();
    await expect(carte.locator('#haEtat')).toHaveText('Relié');

    await page.locator('.jeton-ligne', { hasText: 'Home Assistant' }).getByRole('button').click();
    await page.getByRole('button', { name: 'Révoquer', exact: true }).click();
    await expect(carte).toContainText('Pas encore relié');
    await expect(carte.locator('#haFiche')).toBeHidden();
    expect((await request.get(chemin, { headers: { Authorization: jeton } })).status()).toBe(401);
});
