// UXD-95 : la fin d'un chapitre, sous la dernière planche et par-dessus.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });
const debord = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const lire = (page, chap, p = 4) => page.goto(`/chapitre.html?manga=ref-0&chapter=${chap}&source=weebcentral&page=${p}`);

for (const l of [1280, 360]) test(`la suite en une carte qui mène au chapitre (${l} px)`, async ({ page }) => {
    await page.setViewportSize({ width: l, height: 800 });
    await figer(page, 'dark');
    await lire(page, 'c1');
    const carte = page.locator('#readerNextChapter .fin-carte');
    await carte.scrollIntoViewIfNeeded();
    await expect(carte.locator('.fin-titre')).toHaveText('Chapitre 2');
    await expect(carte.locator('.fin-note')).toHaveText('Encore 10 chapitres après celui-là');
    await expect(carte.getByRole('link', { name: 'Lire' })).toHaveAttribute('href', /chapter=c2&source=weebcentral$/);
    expect(await debord(page)).toBeLessThanOrEqual(0);
    expect((await bloquantes(page)).rapport).toBe('');
    // La barre dit déjà la page : la pastille ne s'écrit plus par-dessus la suite.
    await expect(page.locator('.page-counter-badge')).toBeHidden();
    await page.locator('#readerDetails').evaluate((e) => e.scrollIntoView());
    await expect(page.locator('.page-counter-badge')).toBeHidden();
    await carte.scrollIntoViewIfNeeded();
    // Toute la carte est le lien, pas seulement le bouton.
    await carte.locator('.fin-couv').click({ force: true });
    await expect(page).toHaveURL(/chapter=c2/);
});

test('en pages, tourner la page de trop montre la même carte ; Échap reste ici', async ({ page }) => {
    await figer(page, 'dark');
    await lire(page, 'c1');
    await expect(page.locator('.reader-page-img').first()).toBeVisible();
    await page.evaluate(() => window.navStep(1));
    const voile = page.getByRole('dialog', { name: 'Chapitre 2' });
    await expect(voile).toBeVisible();
    expect((await bloquantes(page)).rapport).toBe('');
    await page.keyboard.press('Escape');
    await expect(voile).toHaveCount(0);
    await page.evaluate(() => window.navStep(1));
    await voile.getByRole('button', { name: 'Rester ici' }).click();
    await expect(voile).toHaveCount(0);
    // Une seconde fois confirme.
    await page.evaluate(() => { window.navStep(1); window.navStep(1); });
    await expect(page).toHaveURL(/chapter=c2/);
});

test('l’enchaînement s’annonce en bas de l’écran, et s’annule', async ({ page }) => {
    await figer(page, 'dark');
    await lire(page, 'c1');
    await page.locator('#readerNextChapter .fin-carte').scrollIntoViewIfNeeded();
    await page.getByRole('switch', { name: 'Enchaîner automatiquement' }).check();
    const annonce = page.locator('.fin-delai');
    await expect(annonce).toContainText(/Chapitre 2 \d s/);
    await expect(annonce).toBeInViewport({ ratio: 1 });
    await annonce.getByRole('button', { name: 'Annuler' }).click();
    await expect(annonce).toHaveCount(0);
    await expect(page).toHaveURL(/chapter=c1/);
});
