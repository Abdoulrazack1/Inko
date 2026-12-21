// UXD-22 : sur grand écran, un clic montre la série à droite, sans quitter la bibliothèque.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

async function ouvrir(page, largeur = 1600) {
    await page.setViewportSize({ width: largeur, height: 900 });
    await figer(page, 'dark');
    await page.goto('/bibliotheque.html', { waitUntil: 'load' });
    await expect(page.locator('#libGrid .lib2-card').first()).toBeVisible();
}
const panneau = (page) => page.getByRole('complementary', { name: 'Série choisie' });
const carte = (page, titre) => page.locator('#libGrid .lib2-card').filter({ hasText: titre });

test('un clic ouvre le panneau, un autre change de série, Échap le ferme', async ({ page }) => {
    await ouvrir(page);
    await carte(page, 'Kaze no Uta').click();
    await expect(panneau(page).getByRole('heading', { name: 'Kaze no Uta' })).toBeVisible();
    await expect(panneau(page).getByRole('link', { name: /Reprendre/ })).toHaveAttribute('href', /chapitre\.html.*c3/);
    await expect(panneau(page).getByRole('heading', { name: 'Derniers chapitres' })).toBeVisible();
    await expect(panneau(page).locator('.bd-chapitres a').first()).toContainText('12');
    await expect(page).toHaveURL(/bibliotheque/);
    // Rien ne passe sous le panneau.
    const p = /** @type {any} */ (await panneau(page).boundingBox());
    for (const b of await page.locator('#libGrid .lib2-card').evaluateAll((c) => c.map((x) => x.getBoundingClientRect().right))) expect(b).toBeLessThanOrEqual(p.x);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });

    await carte(page, 'Atelier Yoru').click();
    await expect(panneau(page).getByRole('heading', { name: 'Atelier Yoru' })).toBeVisible();
    await expect(page.locator('.lib2-card--ouverte')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(panneau(page)).toBeHidden();
    await expect(page.locator('.lib2-card--ouverte')).toHaveCount(0);
});

test('au clavier : Entrée mène dans le panneau, Échap ramène à la carte', async ({ page }) => {
    await ouvrir(page);
    await carte(page, 'Kaze no Uta').focus();
    await page.keyboard.press('Enter');
    await expect(panneau(page).getByRole('link', { name: /Reprendre/ })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(carte(page, 'Kaze no Uta')).toBeFocused();
});

test('double-clic : la page s’ouvre comme avant', async ({ page }) => {
    await ouvrir(page);
    await carte(page, 'Atelier Yoru').dblclick();
    await expect(page).toHaveURL(/serie\.html/);
});

test('réglage coupé, ou écran moyen : le clic ouvre la page', async ({ page }) => {
    await ouvrir(page);
    await page.locator('#btnLibMore').click();
    await page.getByRole('menuitemcheckbox', { name: 'Panneau de détail' }).click();
    await carte(page, 'Atelier Yoru').click();
    await expect(page).toHaveURL(/serie\.html/);
    await page.evaluate(() => localStorage.removeItem('inko_biblio_detail'));
    await ouvrir(page, 1280);
    await carte(page, 'Atelier Yoru').click();
    await expect(page).toHaveURL(/serie\.html/);
});
