// UXD-131 : une attente ou un premier écran montre un lieu d'Inko, pas le sceau
// de la marque sur un aplat.
'use strict';
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', locale: 'fr-FR' });
const fond = (l) => l.evaluate((e) => getComputedStyle(e).backgroundImage);
/** Une réponse qui ne vient pas : la page reste sur son attente. */
const taire = (page, motif) => page.route(motif, () => {});

test('le lecteur d’images attend avec la nuit, même en thème clair', async ({ page }) => {
    await figer(page, 'light');
    await taire(page, /chapters\/[^/]+\/pages/);
    await page.goto('/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1');
    const scene = page.locator('.reader-loading .scene-attente');
    await expect(scene).toBeVisible();
    expect(await fond(scene)).toContain('passage-nuit.svg');
    await expect(page.locator('.reader-loading-info')).not.toBeEmpty();
});

for (const [theme, dessin] of [['light', 'passage-jour.svg'], ['dark', 'passage-nuit.svg']]) {
    test(`l’accueil attend sa reprise avec le passage, thème ${theme}`, async ({ page }) => {
        await figer(page, theme);
        await taire(page, /\/api\/me\/(progress|favorites)/);
        await page.goto('/accueil.html', { waitUntil: 'commit' });
        // L'attente est posée par la page, puis reposée par le script : on suit celle qui est là.
        await expect(page.locator('.cont-skel').first()).toHaveCSS('background-image', new RegExp(dessin));
    });
}

test('les dessins sont servis, et en contraste élevé le titre reste sans image dessous', async ({ page, request }) => {
    for (const n of ['passage-nuit', 'passage-jour', 'barque-nuit', 'barque-jour', 'librairie', 'veillee']) {
        expect((await request.get(`/assets/img/scenes/${n}.svg`)).status(), n).toBe(200);
    }
    await figer(page, 'contrast');
    await page.goto('/connexion.html');
    expect(await fond(page.locator('.cx-cote'))).toBe('none');
});
