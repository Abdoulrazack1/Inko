// DEC-08 : enregistrer une recherche avec ses filtres, la retrouver, régler
// son alerte. Les sources et l'enregistrement des réglages sont simulés :
// rien n'est écrit dans la base de test.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('enregistrer « terminé » sur une recherche, la rouvrir, couper l’alerte, la retirer', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const recherches = [];
    const alertes = [];
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [] }));
    await page.route(/\/search-all\?/, (r) => { recherches.push(new URL(r.request().url()).searchParams.get('q')); r.fulfill({ json: { query: 'vagabond', groups: [{ source: 'mangadex', sourceName: 'MangaDex', lang: 'fr', items: [
        { id: 'v1', title: 'Vagabond', status: 'completed', genres: ['Seinen'] },
        { id: 'v2', title: 'Vagabond Kids', status: 'ongoing', genres: ['Shōnen'] },
    ] }] } }); });
    await page.route(/\/me\/settings$/, (r) => (r.request().method() === 'PUT' ? r.fulfill({ json: { ok: true } }) : r.continue()));
    await page.route(/\/me\/recherches\/alerte$/, (r) => { alertes.push(r.request().postDataJSON()); r.fulfill({ status: 201, json: { ok: true } }); });

    await page.goto('/recherche.html?q=vagabond');
    await expect(page.locator('.se-chip[data-statut="completed"]')).toBeVisible();
    await page.locator('.se-chip[data-statut="completed"]').click();
    await page.locator('[data-se-enregistrer]').click();
    const feuille = page.locator('.mh-feuille');
    await expect(feuille.locator('#seEnregNom')).toHaveValue('vagabond · terminé');
    await feuille.locator('#seEnregNom').fill('Vagabond terminé');
    await feuille.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(feuille).toHaveCount(0);
    // L'enregistrement relance la recherche une fois, pour noter l'existant, sans alerte.
    await expect.poll(() => recherches.length).toBeGreaterThan(1);
    expect(alertes).toEqual([]);

    await page.goto('/recherche.html');
    const ligne = page.locator('.se-enreg-liste li', { hasText: 'Vagabond terminé' });
    await expect(ligne).toContainText('terminé');
    await expect(ligne.locator('a')).toHaveAttribute('href', 'recherche.html?q=vagabond&st=completed');
    const alerte = ligne.locator('[data-rech-alerte]');
    await expect(alerte).toHaveAttribute('aria-pressed', 'true');
    await alerte.click();
    await expect(alerte).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => window.UserData.getRecherches()[0].alerte)).toBe(false);

    // Rouvrir la recherche rend ses critères : seul Vagabond, terminé, reste.
    await ligne.locator('a').click();
    await expect(page.locator('.se-chip[data-statut="completed"]')).toHaveClass(/\bon\b/);
    await expect(page.locator('.se-grid .se-card')).toHaveCount(1);

    await page.goto('/recherche.html');
    await page.locator('.se-enreg-liste li [data-rech-retirer]').click();
    await expect(page.locator('.se-enreg-liste li')).toHaveCount(0);
    expect(await page.evaluate(() => window.UserData.getRecherches().length)).toBe(0);
});
