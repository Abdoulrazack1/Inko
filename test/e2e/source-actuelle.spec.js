// UXD-62 : la page Sources montre d'abord la source qu'on parcourt, et en changer est un geste.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { pireContraste } = require('../helpers/fond-reel');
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

// UXD-86 : une affiche dont la couverture fait le décor, et une carte par source.
test('une couverture toute blanche : le nom, l’état et les boutons se lisent', async ({ page }) => {
    await figer(page, 'light');
    await page.route(/\/api\/img\?|\.invalid\//, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#fff"/></svg>' }));
    await page.route('**/api/extensions/health', (r) => r.fulfill({ json: [{ id: 'weebcentral', oks: 0, fails: 4, streak: 4 }] }));
    for (const [width, height] of [[1280, 800], [768, 1024], [390, 844]]) {
        await page.setViewportSize({ width, height });
        await page.goto('/sources.html');
        await expect(page.locator('#sourceActuelle .decor img')).toHaveCount(1);
        await expect(page.locator('#sourceActuelle .src-sante')).toBeVisible();
        await page.waitForTimeout(300);
        for (const sel of ['.source-actuelle-rang', '.source-actuelle-nom', '.source-actuelle-genre', '#sourceActuelle .src-sante', '[data-actuelle-reglages]'])
            expect(await pireContraste(page, sel), `${sel} en ${width} px`).toBeGreaterThanOrEqual(4.5);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} px`).toBe(true);
    }
});

test('toutes les sources désinstallées : la page propose encore de les remettre', async ({ page }) => {
    await figer(page, 'dark');
    await page.route('**/api/sources', (r) => r.fulfill({ json: [] }));
    await page.route('**/api/extensions/uninstalled', (r) => r.fulfill({ json: ['mangadex'] }));
    await page.goto('/sources.html');
    await expect(page.getByText('Aucune source installée')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Réinstaller' })).toBeVisible();
    await expect(page.locator('#sourceActuelle')).toBeHidden();
    await expect(page.locator('#boutiqueFiltres')).toBeHidden();
});

test('des couvertures qui ne viennent pas se disent, sans bouger la page', async ({ page }) => {
    await figer(page, 'dark');
    await page.route(/\/mangas\/popular/, (r) => r.fulfill({ status: 502, json: { error: 'Site source indisponible' } }));
    await page.goto('/sources.html');
    await expect(page.locator('.source-actuelle-vues')).toHaveText('Ses couvertures ne se chargent pas pour l’instant.');
    await expect(page.getByRole('link', { name: 'Ouvrir le catalogue' })).toBeVisible();
});
