// DEC-13 : des classiques à lire dans l'ordre, et la prochaine étape sur l'accueil.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });

async function preparer(page) {
    await figer(page, 'light');
    // Les réglages du compte, gardés comme le ferait le serveur.
    let reglages = {};
    await page.route(/\/api\/me\/settings/, async (r) => {
        if (r.request().method() !== 'GET') reglages = { ...reglages, ...r.request().postDataJSON() };
        await r.fulfill({ json: reglages });
    });
    await page.route(/\/api\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [
        { mangaId: 'apo', title: 'The Apothecary Diaries', source: 'mangadex', status: 'completed', cover: 'https://couvertures.invalid/2.jpg' },
        { mangaId: 'era', title: 'erased', source: 'mangadex', status: 'reading', cover: 'https://couvertures.invalid/4.jpg' }] }));
    await page.route(/\/api\/parcours\/.*couvertures/, (r) => r.fulfill({ json: { couvertures: { conan: 'https://couvertures.invalid/1.jpg' } } }));
}

for (const l of [1280, 360]) test(`choisir un parcours, cocher ce qui est lu, retrouver la suite sur l'accueil (${l} px)`, async ({ page }) => {
    await page.setViewportSize({ width: l, height: 800 });
    await preparer(page);
    const debord = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

    await page.goto('/parcours.html');
    // Entamé sans le savoir : il passe devant, avec son compte.
    const premier = page.locator('.pc-tuile').first();
    await expect(premier).toContainText('Enquêtes et faux-semblants');
    await expect(premier).toContainText('1 sur 7');
    expect(await debord()).toBeLessThanOrEqual(0);
    expect((await bloquantes(page)).rapport).toBe('');

    await premier.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Enquêtes et faux-semblants');
    const etapes = page.locator('.pc-etape');
    await expect(etapes).toHaveCount(7);
    // La première non lue est l'étape en cours ; une œuvre finie dans la bibliothèque compte seule.
    await expect(etapes.nth(0)).toHaveAttribute('aria-current', 'step');
    await expect(etapes.nth(1).getByRole('button')).toBeDisabled();
    expect(await debord()).toBeLessThanOrEqual(0);
    expect((await bloquantes(page)).rapport).toBe('');

    await etapes.nth(0).getByRole('button', { name: 'Déjà lu : Détective Conan' }).click();
    await expect(etapes.nth(0).getByRole('button')).toBeFocused();
    await expect(etapes.nth(2)).toHaveAttribute('aria-current', 'step');
    await expect(etapes.nth(2).getByRole('link', { name: 'Ouvrir la fiche' })).toHaveAttribute('href', 'serie.html?id=era&source=mangadex');
    await expect(etapes.nth(3).getByRole('link', { name: 'Summer Time Rendering' })).toHaveAttribute('href', 'recherche.html?q=Summer%20Time%20Rendering');

    await page.getByRole('button', { name: 'Suivre ce parcours' }).click();
    await expect(page.locator('#pcSuivre')).toHaveAttribute('aria-pressed', 'true');

    await page.goto('/accueil.html');
    const bloc = page.locator('#shelfParcours');
    await expect(bloc.getByRole('heading', { level: 3 })).toHaveText('Erased');
    await expect(bloc).toContainText('2 sur 7');
    expect(await debord()).toBeLessThanOrEqual(0);
    expect((await bloquantes(page)).rapport).toBe('');

    // On ne le suit plus : l'accueil redevient comme avant.
    await bloc.getByRole('link', { name: 'Voir le parcours' }).click();
    await page.getByRole('button', { name: 'Sur ton accueil' }).click();
    await page.goto('/accueil.html');
    await expect(page.locator('#homeContinue .reprise')).toBeVisible();
    await expect(bloc).toBeHidden();
});
