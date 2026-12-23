// UXD-62 : la page Sources montre d'abord la source qu'on parcourt, et en changer est un geste.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { pireContraste } = require('../helpers/fond-reel');
const { bloquantes } = require('../helpers/axe');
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

        // Le clavier reste sur la source choisie.
        await expect(carte.getByRole('button', { name: 'MangaDex', exact: true })).toBeFocused();
    });

    // UXD-108 : la carte ne porte que « Choisir » ; tout le reste est dans la fiche.
    test(`${nom} : la carte entière ouvre la fiche de la source`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await figer(page, nom === 'pc' ? 'dark' : 'light');
        await page.goto('/sources.html');
        const carte = page.locator('.source-card[data-id="mangadex"]');
        await expect(carte.getByRole('button')).toHaveCount(2);
        await carte.click({ position: { x: 90, y: 12 } });
        const fiche = page.getByRole('dialog', { name: 'MangaDex' });
        await expect(fiche.getByRole('heading', { name: 'MangaDex' })).toBeVisible();
        for (const n of ['Réglages', 'Essayer sur une série', 'Ouvrir le site', 'Journal', 'Versions', 'Désinstaller', 'Tester', 'Parcourir'])
            await expect(fiche.getByRole('button', { name: n })).toHaveCount(1);
        await page.waitForTimeout(350);
        await capture(page, `fiche-${nom}`);
        const { nombre, rapport } = await bloquantes(page);
        expect(nombre, rapport).toBe(0);
        // Éteinte puis rallumée : la fiche et la liste disent la même chose.
        const utiliser = fiche.getByRole('switch', { name: 'Utiliser cette source' });
        await utiliser.uncheck();
        await expect(carte.locator('.source-eteinte')).toHaveText('Désactivée');
        await expect(fiche.getByRole('button', { name: 'La réactiver' })).toBeVisible();
        await expect(utiliser).toBeFocused();
        await utiliser.check();
        await expect(carte.getByRole('button', { name: 'Choisir MangaDex' })).toHaveCount(1);
        // Au téléphone, un appui sur le voile la ferme ; au PC, Échap. Le clavier revient à la carte.
        if (nom === 'tel') await page.mouse.click(195, 90);
        else await page.keyboard.press('Escape');
        await expect(fiche).toHaveCount(0);
        await expect(carte.getByRole('button', { name: 'MangaDex', exact: true })).toBeFocused();
    });
}

test('« Remonter » change la place d’une source parmi les siennes, « Tester » dit ce qu’elle répond', async ({ page }) => {
    await figer(page, 'dark');
    await page.route('**/api/extensions/*/test*', (r) => r.fulfill({ json: { ok: true, count: 20, ms: 640 } }));
    await page.goto('/sources.html');
    const mangas = page.locator('.sources-group').first().locator('.source-card');
    const noms = () => mangas.evaluateAll((x) => x.map((c) => /** @type {HTMLElement} */ (c).dataset.id));
    await expect(mangas.first()).toBeVisible();
    const avant = await noms();
    await page.locator(`[data-fiche="${avant[1]}"]`).click();
    const fiche = page.getByRole('dialog');
    await fiche.getByRole('button', { name: 'Tester' }).click();
    await expect(fiche.locator('.source-test-result')).toHaveText('✓ répond en 640 ms (20 résultats)');
    await fiche.getByRole('button', { name: 'Remonter dans ma liste' }).click();
    await expect.poll(noms).toEqual([avant[1], avant[0], ...avant.slice(2)]);
    await expect(fiche.getByRole('button', { name: 'Remonter dans ma liste' })).toHaveCount(0);   // déjà première
});

test('les sources en panne viennent en tête ; toutes à la fois, elles tiennent en une ligne', async ({ page }) => {
    await figer(page, 'light');
    await page.setViewportSize({ width: 390, height: 844 });
    let enPanne = ['mangadex'];
    await page.route('**/api/extensions/health', async (r) => r.fulfill({ json: enPanne.map((id) => ({ id, oks: 0, fails: 4, streak: 4, error: 'HTTP 500' })) }));
    await page.goto('/sources.html');
    const alertes = page.locator('.src-soucis');
    await expect(alertes).toContainText('MangaDex');
    await expect(alertes).toContainText('Ne répond plus — HTTP 500');
    await alertes.getByRole('button', { name: 'MangaDex' }).click();
    await expect(page.getByRole('dialog', { name: 'MangaDex' })).toBeVisible();
    enPanne = ['a', 'b', 'c', 'd', 'e'];
    await page.route('**/api/sources', (r) => r.fulfill({ json: ['x', ...enPanne].map((id) => ({ id, name: `Source ${id}`, lang: 'fr', type: 'manga', version: '1.0.0', capabilities: [] })) }));
    await page.reload();
    await expect(alertes).toContainText('5 sources ne répondent plus');
    await alertes.getByRole('button', { name: 'Les voir' }).click();
    await expect(page.locator('.source-card[data-id]:visible')).toHaveCount(5);
    await expect(alertes).toBeHidden();
});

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
        for (const sel of ['.source-actuelle-rang', '.source-actuelle-nom', '.source-actuelle-genre', '#sourceActuelle .src-sante', '[data-actuelle-fiche]'])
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
