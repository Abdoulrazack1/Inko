// UXD-33 : au téléphone, le contenu commence au premier écran ; le reste est dans « ⋯ ».
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true });

const PREFS = { everyHours: 4, followed: 6, watched: 6, retentionDays: 30, calme: null, resume: null };

// UXD-62 : sur Sources, la source en cours vient d'abord ; la liste commence au même écran.
test('la liste commence dans le premier tiers de l’écran', async ({ page }) => {
    await figer(page, 'light');
    for (const [p, liste, max] of [['notifications', '#ntList', 220], ['notes', '#jrBody', 330], ['sources', '#sourceActuelle', 220], ['sources', '#sourcesGrid', 660]]) {
        await page.goto(`/${p}.html`, { waitUntil: 'load' });
        await expect(page.locator('[data-actions-plus]')).toBeVisible();
        const y = await page.locator(/** @type {string} */ (liste)).evaluate((e) => e.getBoundingClientRect().top);
        expect(y, /** @type {string} */ (p)).toBeLessThan(/** @type {number} */ (max));
    }
});

test('« ⋯ » presse le vrai bouton, et le panneau y vient entier puis reprend sa place', async ({ page }) => {
    await figer(page, 'light');
    await page.route(/\/notifications\/prefs/, (r) => r.fulfill({ json: PREFS }));
    let lectures = 0;
    page.on('request', (r) => { if (/\/notifications\?/.test(r.url())) lectures++; });
    await page.goto('/notifications.html', { waitUntil: 'networkidle' });
    await expect(page.locator('#ntPrefs')).toBeHidden();
    const avant = lectures;
    await page.locator('[data-actions-plus]').tap();
    await page.getByRole('menuitem', { name: 'Actualiser' }).tap();
    await expect.poll(() => lectures).toBeGreaterThan(avant);
    await expect(page.locator('.mh-feuille')).toHaveCount(0);

    await page.locator('[data-actions-plus]').tap();
    await page.getByRole('menuitem', { name: 'Quand me prévenir' }).tap();
    await expect(page.locator('.mh-feuille #ntFreq')).toBeVisible();
    await page.goBack();
    await expect(page.locator('.mh-feuille')).toHaveCount(0);
    await expect(page.locator('main #ntPrefs')).toHaveCount(1);
    expect(page.url()).toContain('notifications.html');
});

test('journal : l’ordre de lecture garde son état dans le menu', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/notes.html', { waitUntil: 'networkidle' });
    await page.locator('[data-actions-plus]').tap();
    await page.getByRole('menuitemcheckbox', { name: 'Du plus ancien au plus récent' }).tap();
    await expect(page.locator('.mh-feuille')).toHaveCount(0);
    await page.locator('[data-actions-plus]').tap();
    await expect(page.getByRole('menuitemcheckbox', { name: 'Du plus ancien au plus récent' })).toHaveAttribute('aria-checked', 'true');
});

test('sur ordinateur, tout reste à plat', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await figer(page, 'light');
    await page.goto('/notifications.html', { waitUntil: 'load' });
    await expect(page.locator('[data-actions-plus]')).toBeHidden();
    await expect(page.locator('#ntEffacer')).toBeVisible();
});
