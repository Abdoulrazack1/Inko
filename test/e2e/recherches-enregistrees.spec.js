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
    const versHub = [];   // ce qui part vers le hub, dans l'ordre
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [] }));
    await page.route(/\/search-all\?/, (r) => { recherches.push(new URL(r.request().url()).searchParams.get('q')); r.fulfill({ json: { query: 'vagabond', groups: [{ source: 'mangadex', sourceName: 'MangaDex', lang: 'fr', items: [
        { id: 'v1', title: 'Vagabond', status: 'completed', genres: ['Seinen'] },
        { id: 'v2', title: 'Vagabond Kids', status: 'ongoing', genres: ['Shōnen'] },
    ] }] } }); });
    await page.route(/\/me\/settings$/, (r) => {
        if (r.request().method() !== 'PUT') return r.continue();
        versHub.push(`réglages:${r.request().postDataJSON().userdata?.recherches?.length ?? '?'}`);
        return r.fulfill({ json: { ok: true } });
    });
    let relance = 202;
    await page.route(/\/me\/recherches\/relancer$/, (r) => { versHub.push('relancer'); r.fulfill({ status: relance, json: relance === 202 ? { ok: true } : { error: 'Route inconnue' } }); });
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
    // Le hub la relance une première fois, pour noter l'existant. Il la lit
    // dans les réglages : elle y est donc arrivée avant qu'on le lui demande.
    await expect.poll(() => versHub.at(-1)).toBe('relancer');
    expect(versHub.at(-2)).toBe('réglages:1');
    expect(recherches, 'le navigateur ne refait pas ce que fait le hub').toHaveLength(1);

    // Un hub d'avant ne sait pas le faire : le navigateur s'en charge, sans alerte.
    relance = 404;
    await page.evaluate(() => window.MHRecherches.relancer());
    expect(recherches).toHaveLength(2);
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
    await expect(page.locator('.se-meilleur')).toHaveCount(1);
    await expect(page.locator('.se-grid .se-card')).toHaveCount(0);

    await page.goto('/recherche.html');
    await page.locator('.se-enreg-liste li [data-rech-retirer]').click();
    await expect(page.locator('.se-enreg-liste')).toHaveCount(0);
    expect(await page.evaluate(() => window.UserData.getRecherches().length)).toBe(0);
});
