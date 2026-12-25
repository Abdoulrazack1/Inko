// UXD-131 : une attente ou un premier écran montre une œuvre ancienne, pas le sceau
// de la marque sur un aplat.
'use strict';
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', locale: 'fr-FR' });
const fond = (l) => l.evaluate((e) => getComputedStyle(e).backgroundImage);
/** Une réponse qui ne vient pas : la page reste sur son attente. */
const taire = (page, motif) => page.route(motif, () => {});

test('le lecteur d’images attend avec une planche de Hokusai', async ({ page }) => {
    await figer(page, 'light');
    await taire(page, /chapters\/[^/]+\/pages/);
    await page.goto('/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1');
    const scene = page.locator('.reader-loading .scene-attente');
    await expect(scene).toBeVisible();
    expect(await fond(scene)).toContain('planche-guerrier.webp');
    await expect(page.locator('.reader-loading-info')).not.toBeEmpty();
});

test('la couverture de la série prend la place de la planche dès qu’elle est connue', async ({ page }) => {
    await figer(page, 'dark');
    await taire(page, /chapters\/[^/]+\/pages/);
    await page.goto('/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1');
    await expect(page.locator('.reader-loading .scene-attente > img')).toBeVisible();
});

for (const theme of ['light', 'dark']) {
    test(`l’accueil attend sa reprise avec l’estampe, thème ${theme}`, async ({ page }) => {
        await figer(page, theme);
        await taire(page, /\/api\/me\/(progress|favorites)/);
        await page.goto('/accueil.html', { waitUntil: 'commit' });
        // L'attente est posée par la page, puis reposée par le script : on suit celle qui est là.
        await expect(page.locator('.cont-skel').first()).toHaveCSS('background-image', /oies\.webp/);
    });
}

test('une lecture est en cours : pas d’estampe avant la carte « Reprendre »', async ({ page }) => {
    await figer(page, 'light');
    await page.addInitScript(() => localStorage.setItem('mh_lecture', '1'));
    await taire(page, /\/api\/me\/(progress|favorites)/);
    await page.goto('/accueil.html', { waitUntil: 'load' });
    await expect(page.locator('.cont-skel').first()).toHaveCSS('background-image', 'none');
});

test('les œuvres sont servies, et en contraste élevé le titre reste sans image dessous', async ({ page, request }) => {
    for (const n of ['planche-guerrier', 'planche-lecteurs', 'vague', 'oies', 'pont', 'prunier']) {
        expect((await request.get(`/assets/img/scenes/${n}.webp`)).status(), n).toBe(200);
    }
    await figer(page, 'contrast');
    await page.goto('/connexion.html');
    expect(await fond(page.locator('.cx-cote'))).toBe('none');
});
