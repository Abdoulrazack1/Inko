// D'une page à l'autre sans écran vide : la couverture touchée devient celle de
// la fiche, et la fiche montre titre et couverture avant la réponse de la source.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const noter = (page) => page.addInitScript(() => {
    window.addEventListener('pagereveal', (e) => {
        const vt = /** @type {any} */ (e).viewTransition;
        const nav = /** @type {any} */ (window).navigation?.activation;
        if (!vt) { sessionStorage.setItem('essai', `sans (${location.pathname}, ${nav?.navigationType}, venant de ${nav?.from?.url})`); return; }
        vt.ready.then(() => {
            const noms = document.getAnimations().map((a) => /** @type {any} */ (a.effect)?.pseudoElement || '').filter(Boolean);
            sessionStorage.setItem('essai', JSON.stringify([...new Set(noms)]));
        }, () => sessionStorage.setItem('essai', 'coupee'));
    });
});
const vu = (page) => page.evaluate(() => sessionStorage.getItem('essai'));

for (const [nom, w, h] of /** @type {[string, number, number][]} */ ([['pc', 1440, 900], ['téléphone', 390, 844]])) {
    test(`du catalogue à la fiche, la couverture voyage (${nom})`, async ({ page }) => {
        await page.setViewportSize({ width: w, height: h });
        await figer(page, 'dark');
        await noter(page);
        // La source met une seconde et demie : la fiche ne reste pas vide.
        await page.route(/\/api\/.*mangas\/ref-0(\?|$)/, async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.fallback(); });
        await page.goto('/catalogue.html', { waitUntil: 'networkidle' });
        const carte = page.locator('[data-manga-id="ref-0"], .manga-card').first();
        const titre = (await carte.locator('.manga-card-title').innerText()).trim();
        await carte.locator('a.manga-card-link').click();
        await page.waitForURL(/serie\.html/);
        await expect(page.locator('.serie-title')).toHaveText(titre, { timeout: 1200 });
        await expect(page.getByText('Chargement de la fiche…')).toBeVisible();
        // Le navigateur peut refuser une transition (machine chargée) : la page
        // n'y est pour rien. On refait alors le trajet, deux fois au plus.
        const voyage = () => expect.poll(() => vu(page), { timeout: 4000 }).toContain('couverture').then(() => true, () => false);
        for (let i = 0; i < 2 && !await voyage(); i++) {
            await page.goto('/catalogue.html', { waitUntil: 'networkidle' });
            await page.locator('a.manga-card-link').first().click();
            await page.waitForURL(/serie\.html/);
        }
        await expect.poll(() => vu(page)).toContain('couverture');
        await expect(page.getByText('Chargement de la fiche…')).toHaveCount(0);
        await expect(page.locator('.serie-cover img')).toBeVisible();
    });
}

test('animations réduites : aucune transition', async ({ page }) => {
    await figer(page, 'dark');
    await noter(page);
    await page.goto('/catalogue.html', { waitUntil: 'networkidle' });
    await page.evaluate(() => /** @type {any} */ (window).Storage.setPref('animations', 'reduites'));
    await page.goto('/stats.html', { waitUntil: 'load' });
    await page.locator('.header-nav a[href*="bibliotheque"]').first().click();
    await page.waitForURL(/bibliotheque/);
    await expect.poll(() => vu(page)).toMatch(/sans|coupee/);
});

test('une œuvre floutée ne montre pas sa couverture au passage', async ({ page }) => {
    await figer(page, 'dark');
    await page.goto('/catalogue.html', { waitUntil: 'networkidle' });
    const transmis = await page.evaluate(() => {
        const a = /** @type {HTMLAnchorElement} */ (document.querySelector('a.manga-card-link'));
        a.dataset.nsfw = '1';
        a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return sessionStorage.getItem('inko_passage');
    });
    expect(transmis).toBeNull();
});
