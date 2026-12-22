// UXD-96 : les réglages du lecteur, en quatre volets.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });

for (const l of [1280, 360]) test(`quatre volets, au clavier aussi, sans rien qui dépasse (${l} px)`, async ({ page }) => {
    await page.setViewportSize({ width: l, height: 800 });
    await figer(page, 'dark');
    await page.goto('/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=2');
    await expect(page.locator('.reader-page-img').first()).toBeVisible();
    await page.locator('#btnReaderSettings').click();
    const panneau = page.getByRole('dialog', { name: 'Réglages du lecteur' });
    for (const nom of ['Page', 'Image', 'Gestes', 'Lecture']) {
        await panneau.getByRole('tab', { name: nom }).click();
        await expect(panneau.getByRole('tabpanel')).toHaveCount(1);
        await expect(panneau.getByRole('tabpanel', { name: nom })).toBeVisible();
        const large = await panneau.locator('.rs-corps').evaluate((e) => e.scrollWidth - e.clientWidth);
        expect(large, nom).toBeLessThanOrEqual(0);
        expect((await bloquantes(page)).rapport, nom).toBe('');
    }
    // Les flèches passent d'un volet à l'autre, sans tourner la page derrière.
    await panneau.getByRole('tab', { name: 'Lecture' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(panneau.getByRole('tab', { name: 'Page', exact: true })).toBeFocused();
    await expect(page.locator('.reader-nav-page strong')).toHaveText('2');

    // Le même volet se rouvre ; Échap ferme.
    await panneau.getByRole('tab', { name: 'Image' }).click();
    await page.keyboard.press('Escape');
    await expect(panneau).toHaveCount(0);
    await page.locator('#btnReaderSettings').click();
    await expect(panneau.getByRole('tab', { name: 'Image' })).toHaveAttribute('aria-selected', 'true');
    await panneau.getByRole('button', { name: 'Sépia' }).click();
    await expect(page.locator('#readerViewerWrap')).toHaveCSS('background-color', 'rgb(241, 231, 208)');
});
