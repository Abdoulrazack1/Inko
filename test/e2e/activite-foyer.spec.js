// SOC-06 : « Dans le foyer » sur l'accueil, et l'interrupteur dans les
// paramètres. L'activité et l'enregistrement du réglage sont simulés.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('l’accueil montre ce que le foyer lit, le réglage se coupe', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const envoyes = [];
    await page.route(/\/me\/settings$/, (r) => {
        if (r.request().method() !== 'PUT') return r.continue();
        envoyes.push(r.request().postDataJSON());
        return r.fulfill({ json: { ok: true } });
    });
    const hier = new Date(Date.now() - 86400000).toISOString();
    await page.route(/\/me\/foyer\/activite$/, (r) => r.fulfill({ json: { actif: true, lignes: [
        { membre: 'Alex', action: 'termine', titre: 'Série du foyer', mangaId: 'sf1', source: 'mangadex', cover: null, le: hier },
    ] } }));
    await page.goto('/accueil.html');
    const bloc = page.locator('#shelfFoyer');
    await expect(bloc).toBeVisible();
    await expect(bloc.locator('.foyer-ligne a')).toContainText('Alex a terminé');
    await expect(bloc.locator('.foyer-ligne a')).toContainText('« Série du foyer »');
    await expect(bloc.locator('.foyer-ligne a')).toContainText('hier');
    await expect(bloc.locator('.foyer-ligne a')).toHaveAttribute('href', 'serie.html?id=sf1&source=mangadex');

    await page.goto('/parametres.html#cardFoyer');
    const partage = page.getByRole('checkbox', { name: 'Partager mon activité avec le foyer' });
    await expect(partage).toBeChecked();
    // Toute la ligne de texte bascule l'interrupteur.
    await page.getByText('Partager mon activité avec le foyer').click();
    await expect(partage).not.toBeChecked();
    await expect.poll(() => envoyes.some((c) => c.activite_foyer === 'non')).toBe(true);
});
