// UXD-11 : une seule infobulle, celle d'Inko, avec la touche ; au clavier aussi.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', locale: 'fr-FR', viewport: { width: 1280, height: 800 } });
const bulle = (page) => page.locator('.mh-bulle.vue');

test('au survol : la phrase et sa touche, puis tout redevient comme avant', async ({ page }) => {
    await figer(page, 'dark');
    await page.goto('/catalogue.html', { waitUntil: 'networkidle' });
    const b = page.locator('#btnMusic');
    const titre = await b.getAttribute('title');
    await b.hover();
    await expect(bulle(page)).toContainText('Musique');
    await expect(bulle(page).locator('kbd')).toHaveText('M');
    // Jamais deux bulles : celle du navigateur n'a plus rien à montrer.
    expect(await b.getAttribute('title')).toBeNull();
    await expect(page.getByRole('button', { name: /^Musique/ })).toHaveCount(1);
    const r = await bulle(page).boundingBox();
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(1280);
    await page.mouse.move(640, 500);
    await expect(bulle(page)).toHaveCount(0);
    expect(await b.getAttribute('title')).toBe(titre);
});

test('au clavier elle s’ouvre, Échap la ferme', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/catalogue.html', { waitUntil: 'networkidle' });
    // Les suggestions ouvertes ne retiennent pas la tabulation : Tab mène à la
    // commande suivante, et la liste se ferme.
    await page.locator('#headerSearch').focus();
    await expect(page.locator('#searchDropdown a').first()).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.locator('#btnMusic')).toBeFocused();
    await expect(page.locator('#searchDropdown')).toBeHidden();
    // L'en-tête se redessine quand le compte arrive : le focus posé avant s'y perdrait.
    await expect(async () => {
        await page.locator('#headerSearch').focus();
        await page.keyboard.press('Tab');
        // La bulle est lue avant l'attribut : selon la vitesse, il est déjà retiré.
        await expect(bulle(page)).toBeVisible({ timeout: 2000 });
    }).toPass();
    const nom = await page.evaluate(() => document.activeElement?.getAttribute('title') || document.activeElement?.getAttribute('aria-label'));
    expect(nom).toBeTruthy();
    await page.keyboard.press('Escape');
    await expect(bulle(page)).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('title'))).toBe(nom);
});

test('un titre qui répète le texte visible n’ouvre rien', async ({ page }) => {
    await figer(page, 'dark');
    await page.goto('/catalogue.html', { waitUntil: 'networkidle' });
    await page.evaluate(() => { const b = document.createElement('button'); b.id = 'essai'; b.title = 'Essai'; b.textContent = 'Essai'; document.querySelector('main')?.prepend(b); });
    await page.locator('#essai').hover();
    await page.waitForTimeout(700);
    await expect(bulle(page)).toHaveCount(0);
});
