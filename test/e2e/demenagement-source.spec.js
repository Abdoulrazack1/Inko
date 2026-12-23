// SRC-05 : un site qui a changé de domaine, sans attendre la mise à jour de l'extension.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test.afterEach(async ({ request }) => {
    // Ne rien laisser derrière : l'adresse d'origine est rétablie.
    const jeton = await request.post('/api/auth/local').then((r) => r.json()).then((j) => j.token).catch(() => null);
    if (jeton) await request.put('/api/instance/reseau', { data: { adresses: { mangadex: '' } }, headers: { Authorization: `Bearer ${jeton}` } });
});

test('un domaine qui ne répond plus propose une nouvelle adresse, appliquée par le hub', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/extensions\/health(\?|$)/, async (r) => {
        const reel = await (await r.fetch()).json();
        // Les autres repartent d'un état neutre : leur vraie santé dépend du réseau.
        for (const s of reel) Object.assign(s, { oks: 0, fails: 0, streak: 0, error: null, historique: null }, s.id === 'mangadex' && { fails: 4, streak: 4, error: 'getaddrinfo ENOTFOUND api.mangadex.org' });
        return r.fulfill({ json: reel });
    });
    await page.goto('/sources.html');
    const alerte = page.locator('.src-souci', { hasText: 'MangaDex' });
    await expect(alerte.locator('.src-verif')).toContainText('Le site ne répond plus à son adresse : il a peut-être déménagé.');

    await alerte.getByRole('button', { name: 'Indiquer la nouvelle adresse' }).click();
    const feuille = page.getByRole('dialog', { name: 'Adresse de MangaDex' });
    await expect(feuille).toBeVisible();
    const champ = feuille.getByLabel('Nouvelle adresse');
    await champ.fill('https://exemple.org/chemin');
    await feuille.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(feuille.locator('.src-adresse-erreur')).toContainText('Nouvelle adresse invalide');

    await champ.fill('https://mangadex.example/');
    await feuille.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(feuille).toBeHidden();
    // La fiche dit quels sites elle contacte désormais.
    await page.locator('.source-card [data-fiche="mangadex"]').click();
    const fiche = page.getByRole('dialog', { name: 'MangaDex', exact: true });
    await expect(fiche.locator('.source-hotes')).toContainText('mangadex.example');
    await expect(fiche.locator('.source-hotes')).toContainText('a déménagé (avant : api.mangadex.org)');
    const sources = await (await page.request.get('/api/sources')).json();
    expect(sources.find((s) => s.id === 'mangadex').adresse).toBe('https://mangadex.example');

    // Revenir en arrière.
    await fiche.getByRole('button', { name: 'Changer l’adresse' }).click();
    await page.getByRole('dialog', { name: 'Adresse de MangaDex' }).getByRole('button', { name: 'Revenir à l’adresse d’origine' }).click();
    await expect(fiche.locator('.source-hotes')).not.toContainText('a déménagé');
});
