// UXD-62 : la page Sources montre d'abord la source qu'on parcourt, et en changer est un geste.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block' });
const capture = async (page, nom) => { if (process.env.INKO_CAPTURE) await page.screenshot({ path: `${process.env.INKO_CAPTURE}${nom}.png` }); };

for (const [nom, width, height] of [['pc', 1440, 900], ['tel', 390, 844]]) {
    test(`${nom} : choisir une autre source la met en tête, avec ses couvertures`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await figer(page, nom === 'pc' ? 'dark' : 'light');
        await page.goto('/sources.html');
        const tete = page.locator('#sourceActuelle');
        await expect(tete.getByRole('heading')).toHaveText('Weeb Central');
        await expect(tete.locator('.source-actuelle-vues a').first()).toHaveAttribute('href', /serie\.html\?id=.+&source=weebcentral/);
        // Aucune couverture coupée sur PC ; au téléphone, elles défilent.
        if (nom === 'pc') {
            const [zone, derniere] = await tete.locator('.source-actuelle-vues').evaluate((e) => [e.getBoundingClientRect(), [...e.children].filter((x) => x.offsetWidth).at(-1).getBoundingClientRect()].map((r) => Math.round(r.right)));
            expect(derniere).toBeLessThanOrEqual(zone);
        }
        const carte = page.locator('.source-card[data-id="mangadex"]');
        await carte.getByRole('button', { name: 'Choisir MangaDex' }).click();
        await expect(tete.getByRole('heading')).toHaveText('MangaDex');
        await expect(tete).toContainText('Mangas · Plusieurs langues');
        await expect(carte.locator('.source-active-badge')).toHaveText('Choisie');
        await expect(page.getByText('Tu parcours maintenant MangaDex.')).toBeVisible();

        await carte.getByLabel('Autres actions pour MangaDex').click();
        await expect(carte.getByRole('button', { name: 'Tester' })).toBeVisible();
        await capture(page, nom);
        if (nom === 'tel') {
            // La feuille tient en bas, au-dessus de la barre ; un appui sur le voile la ferme.
            const bas = await carte.locator('.source-plus-menu').evaluate((e) => Math.round(e.getBoundingClientRect().bottom));
            expect(bas).toBe(height);
            await page.mouse.click(195, 90);
        } else await page.keyboard.press('Escape');
        await expect(carte.getByRole('button', { name: 'Tester' })).toBeHidden();
    });
}

test('des couvertures qui ne viennent pas se disent, sans bouger la page', async ({ page }) => {
    await figer(page, 'dark');
    await page.route(/\/mangas\/popular/, (r) => r.fulfill({ status: 502, json: { error: 'Site source indisponible' } }));
    await page.goto('/sources.html');
    await expect(page.locator('.source-actuelle-vues')).toHaveText('Ses couvertures ne se chargent pas pour l’instant.');
    await expect(page.getByRole('link', { name: 'Ouvrir le catalogue' })).toBeVisible();
});
