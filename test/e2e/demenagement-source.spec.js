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
        for (const s of reel) if (s.id === 'mangadex') Object.assign(s, { oks: 0, fails: 4, streak: 4, error: 'getaddrinfo ENOTFOUND api.mangadex.org' });
        return r.fulfill({ json: reel });
    });
    await page.goto('/sources.html');
    const carte = page.locator('.source-card[data-id="mangadex"]');
    await expect(carte.locator('.src-verif')).toContainText('Le site ne répond plus à son adresse : il a peut-être déménagé.');

    await carte.getByRole('button', { name: 'Indiquer la nouvelle adresse' }).click();
    const feuille = page.getByRole('dialog', { name: 'Adresse de MangaDex' });
    await expect(feuille).toBeVisible();
    const champ = feuille.getByLabel('Nouvelle adresse');
    await champ.fill('https://exemple.org/chemin');
    await feuille.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(feuille.locator('.src-adresse-erreur')).toContainText('Nouvelle adresse invalide');

    await champ.fill('https://mangadex.example/');
    await feuille.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(feuille).toBeHidden();
    await expect(carte.locator('.source-hotes')).toContainText('mangadex.example');
    await expect(carte.locator('.source-hotes')).toContainText('a déménagé (avant : api.mangadex.org)');
    const sources = await (await page.request.get('/api/sources')).json();
    expect(sources.find((s) => s.id === 'mangadex').adresse).toBe('https://mangadex.example');

    // Revenir en arrière.
    await carte.locator('.source-details > summary').click();
    await carte.getByRole('button', { name: 'Changer l’adresse' }).click();
    await page.getByRole('dialog', { name: 'Adresse de MangaDex' }).getByRole('button', { name: 'Revenir à l’adresse d’origine' }).click();
    await expect(carte.locator('.source-hotes')).not.toContainText('a déménagé');
});
