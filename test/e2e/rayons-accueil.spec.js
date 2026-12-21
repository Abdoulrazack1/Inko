// DEC-09 : composer des rayons de l'accueil à partir de sa bibliothèque.
// Les favoris sont simulés ; « Rétablir » remet l'accueil d'origine à la
// fin, les réglages étant gardés dans la base e2e partagée.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('ajouter un rayon « catégorie », le monter en tête, puis le retirer', async ({ page }) => {
    test.setTimeout(60000);
    await passerPremierLancement(page, { consentement: true });
    const favs = [
        { mangaId: 'ra1', title: 'Shōnen un', source: 'mangadex', category: 'Shōnen', status: 'reading', unreadCount: 4, cover: '' },
        { mangaId: 'ra2', title: 'Shōnen deux', source: 'mangadex', category: 'Shōnen', status: 'paused', unreadCount: 0, cover: '' },
        { mangaId: 'ra3', title: 'Autre', source: 'mangadex', category: 'Seinen', status: 'reading', unreadCount: 9, cover: '' },
    ];
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: favs }));
    const ordre = () => page.evaluate(() => [...document.querySelectorAll('.home > section')].filter((s) => !s.hidden).map((s) => s.id));
    await page.goto('/accueil.html');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    try {
        await page.locator('[data-accueil-blocs]').click();
        const ajout = page.locator('.accueil-rayon-ajout');
        await ajout.locator('[name="type"]').selectOption('categorie');
        await expect(ajout.locator('[name="valeur"] option')).toHaveText(['Seinen', 'Shōnen']);
        await ajout.locator('[name="valeur"]').selectOption('Shōnen');
        await ajout.getByRole('button', { name: 'Ajouter' }).click();
        await expect(page.getByRole('checkbox', { name: 'Shōnen' })).toBeChecked();
        // Le même rayon n'est pas ajouté deux fois.
        await ajout.locator('[name="type"]').selectOption('categorie');
        await ajout.locator('[name="valeur"]').selectOption('Shōnen');
        await ajout.getByRole('button', { name: 'Ajouter' }).click();
        await expect(page.getByRole('checkbox', { name: 'Shōnen' })).toHaveCount(1);
        // « Les plus en retard » n'a rien à choisir.
        await ajout.locator('[name="type"]').selectOption('retard');
        await expect(ajout.locator('[name="valeur"]')).toBeHidden();
        await ajout.getByRole('button', { name: 'Ajouter' }).click();

        const monter = page.getByRole('button', { name: 'Monter : Shōnen' });
        while (await monter.isEnabled()) await monter.click();
        await page.getByRole('button', { name: 'Terminé' }).click();

        const rayon = page.locator('section[data-rayon="categorie"]');
        await expect(rayon.locator('.shelf-title')).toHaveText('Shōnen');
        await expect(rayon.locator('.shelf-card')).toHaveCount(2);
        await expect(rayon.locator('.shelf-sub')).toHaveText('2 séries');
        expect((await ordre())[0]).toBe(await rayon.getAttribute('id'));
        const retard = page.locator('section[data-rayon="retard"]');
        await expect(retard.locator('.shelf-name')).toHaveText(['Autre', 'Shōnen un']);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

        // Retenu au rechargement.
        await page.reload();
        await expect(page.locator('section[data-rayon="categorie"] .shelf-card')).toHaveCount(2);

        await page.locator('[data-accueil-blocs]').click();
        await page.getByRole('button', { name: 'Retirer le rayon : Shōnen' }).click();
        await expect(page.getByRole('checkbox', { name: 'Shōnen' })).toHaveCount(0);
        await expect(page.locator('section[data-rayon="categorie"]')).toHaveCount(0);
    } finally {
        if (!(await page.locator('.mh-feuille').count())) await page.locator('[data-accueil-blocs]').click();
        const garde = page.waitForResponse((r) => r.url().includes('/me/settings') && r.request().method() === 'PUT');
        await page.getByRole('button', { name: 'Rétablir' }).click();
        await garde;
        await expect(page.locator('section[data-rayon]')).toHaveCount(0);
    }
});
