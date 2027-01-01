// Le lecteur de mangas sans souris : miniatures, barre de progression, boutons.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR', viewport: { width: 1280, height: 900 } });

test('miniatures, barre de progression et boutons répondent au clavier', async ({ page }) => {
    await figer(page, 'dark');
    await page.goto('/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1', { waitUntil: 'load' });
    const actuelle = page.locator('#readerThumbnails [aria-current="page"]');
    await expect(page.locator('.reader-page-img.loaded').first()).toBeVisible();
    await expect(actuelle).toHaveAccessibleName(/^Page\s1$/);
    // Un seul arrêt de Tab, quel que soit le nombre de pages.
    await expect(page.locator('#readerThumbnails [tabindex="0"]')).toHaveCount(1);

    await actuelle.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#readerThumbnails button').nth(2)).toBeFocused();
    await expect(actuelle).toHaveAccessibleName(/1$/);   // se déplacer ne tourne pas la page
    await page.keyboard.press('Space');
    await expect(actuelle).toHaveAccessibleName(/3$/);

    // La barre de progression avançait de deux pages à la fois.
    const barre = page.getByRole('slider', { name: 'Progression dans le chapitre' });
    await barre.focus();
    await page.keyboard.press('Home');
    await expect(barre).toHaveAttribute('aria-valuenow', '1');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    await expect(barre).toHaveAttribute('aria-valuenow', '2');

    // Espace active le bouton choisi au clavier au lieu de faire défiler.
    const mode = page.locator('#readerModebar [data-mode="double"]');
    await barre.focus();
    await page.keyboard.press('Shift+Tab');
    await mode.focus();
    await page.keyboard.press('Space');
    await expect(page.locator('.reader-spread')).toBeVisible();
});
