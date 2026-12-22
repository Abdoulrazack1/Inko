// UXD-23 : le menu du clic droit à côté de la souris, et la sélection comme dans un explorateur.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', locale: 'fr-FR', viewport: { width: 1280, height: 800 } });

const cartes = (page) => page.locator('#libGrid .lib2-card');
async function biblio(page) {
    await figer(page, 'dark');
    await page.goto('/bibliotheque.html', { waitUntil: 'networkidle' });
    await expect(cartes(page).nth(3)).toBeVisible();
}

test('le menu s’ouvre au pointeur, reste dans l’écran, et se ferme', async ({ page }) => {
    await biblio(page);
    const b = await cartes(page).first().boundingBox();
    await page.mouse.click(b.x + 40, b.y + 60, { button: 'right' });
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    const m = await menu.boundingBox();
    expect(Math.abs(m.x - (b.x + 40))).toBeLessThan(4);
    expect(m.y + m.height).toBeLessThanOrEqual(800);
    await page.mouse.click(1270, 790);
    await expect(menu).toHaveCount(0);
    await expect(page).toHaveURL(/bibliotheque/);
});

test('Ctrl+clic, Maj+clic, Ctrl+A et Échap', async ({ page }) => {
    await biblio(page);
    const total = await cartes(page).count();
    const avant = await cartes(page).nth(0).boundingBox();
    await cartes(page).nth(0).click({ modifiers: ['Control'] });
    await expect(page.locator('#bulkCount')).toHaveText('1 sélectionné');
    const apres = await cartes(page).nth(0).boundingBox();
    if (await page.evaluate(() => scrollY > 0)) expect(Math.abs(apres.y - avant.y)).toBeLessThan(3);
    await cartes(page).nth(2).click({ modifiers: ['Shift'] });
    await expect(page.locator('.lib2-card.selected')).toHaveCount(3);
    await cartes(page).nth(1).click({ modifiers: ['Control'] });
    await expect(page.locator('.lib2-card.selected')).toHaveCount(2);

    await cartes(page).nth(0).click({ button: 'right' });
    await expect(page.getByRole('menu', { name: '2 séries' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.lib2-card.selected')).toHaveCount(2);

    await page.keyboard.press('Control+a');
    await expect(page.locator('.lib2-card.selected')).toHaveCount(total);
    await page.keyboard.press('Escape');
    await expect(page.locator('.lib2-card.selected')).toHaveCount(0);
    await expect(page.locator('#libBulkBar')).toBeHidden();
});

test('un rectangle tracé à la souris prend les séries qu’il touche', async ({ page }) => {
    await biblio(page);
    const a = await cartes(page).nth(0).boundingBox(), b = await cartes(page).nth(1).boundingBox();
    await page.mouse.move(a.x + 30, a.y + 80);
    await page.mouse.down();
    await page.mouse.move(b.x + 40, b.y + 140, { steps: 6 });
    await expect(page.locator('.mh-rectangle')).toBeVisible();
    await page.mouse.up();
    await expect(page.locator('.mh-rectangle')).toHaveCount(0);
    await expect(page.locator('.lib2-card.selected')).toHaveCount(2);
    if (process.env.INKO_CAPTURE) {
        await cartes(page).nth(1).click({ button: 'right' });
        await expect(page.getByRole('menu')).toBeVisible();
        await page.waitForTimeout(500);
        await page.screenshot({ path: process.env.INKO_CAPTURE });
        await page.keyboard.press('Escape');
    }
    await expect(page).toHaveURL(/bibliotheque/);
    // La barre d'actions ne passe pas sous la barre latérale.
    expect((await page.locator('#libBulkBar').boundingBox()).x).toBeGreaterThanOrEqual(216);
    // Le clic suivant n'est pas avalé.
    await cartes(page).nth(1).click();
    await expect(page.locator('.lib2-card.selected')).toHaveCount(1);
});

test('chapitres : clic droit, Ctrl+clic', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/sources\/[^/]+\/mangas\/clic-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'clic-e2e', title: 'Clic', description: '', genres: [], authors: [], cover: '' } }));
    const results = [6, 5, 4, 3, 2, 1].map((n) => ({ id: 'cd' + n, chapter: n, title: 'Titre ' + n, lang: 'fr', pages: 20, publishedAt: '2026-01-01' }));
    await page.route(/\/mangas\/clic-e2e\/chapters/, (r) => r.fulfill({ json: { results, total: 6 } }));
    await page.goto('/serie.html?id=clic-e2e&source=mangadex');
    await page.locator('[data-tab="chapitres"]').click();
    const rangs = page.locator('.chapter-row');
    await rangs.nth(3).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Lu jusqu’ici' }).click();
    await expect(page.locator('.chapter-row--read')).toHaveCount(3);
    await rangs.nth(5).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Marquer non lu' }).click();
    await expect(page.locator('.chapter-row--read')).toHaveCount(2);
    await rangs.nth(0).click({ modifiers: ['Control'] });
    await rangs.nth(1).click({ modifiers: ['Control'] });
    await expect(page.locator('.chap-selection-n')).toHaveText('2 chapitres');
    await rangs.nth(1).click({ button: 'right' });
    await expect(page.getByRole('menu', { name: '2 chapitres' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Tout désélectionner' }).click();
    await expect(page.locator('.chapter-row.choisi')).toHaveCount(0);
});
