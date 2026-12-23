// UXD-24 : une seule carte des touches, modifiable, et la palette qui trouve ses séries.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });

test('changer une touche du lecteur, l’échanger, la retrouver dans l’aide et dans le lecteur', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/me\/preferences(\?|$)/, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: {} }) : r.fulfill({ json: { ok: true } })));
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [{ mangaId: 'tk', title: 'L’Épée <b>', source: 'mangadex', status: 'reading', cover: '' }] }));
    await page.goto('/parametres.html#shortcutsCard');
    const carte = page.locator('#shortcutsCard');
    const bouton = (id) => carte.locator(`[data-sc="${id}"]`);
    await expect(bouton('signet')).toHaveText('b');
    await expect(carte.locator('h3')).toHaveText(['Partout', 'Dans les deux lecteurs', 'Lecteur de mangas', 'Lecteur de romans']);
    await bouton('signet').click();
    await page.keyboard.press('g');
    await expect(bouton('signet')).toHaveText('g');
    await expect(bouton('grille')).toHaveText('b');
    await expect(page.getByText('Touche échangée avec')).toBeVisible();
    await expect(bouton('signet')).toBeFocused();
    if (process.env.INKO_CAPTURE) await carte.screenshot({ path: process.env.INKO_CAPTURE });

    await page.locator('h1').first().click();
    await page.keyboard.press('?');
    const aide = page.locator('#mhShortcuts');
    await expect(aide).toContainText('Poser un signet (mangas)');
    await page.keyboard.press('Escape');
    await expect(aide).toHaveCount(0);

    await page.goto('/bibliotheque.html');
    await expect(page.locator('.lib2-card')).toHaveCount(1);
    await page.keyboard.press('Control+k');
    await page.locator('#cmdInput').fill('epee');
    const ligne = page.locator('#cmdList .cmd-row').first();
    await expect(ligne).toContainText('L’Épée <b>');
    await expect(page.getByRole('group', { name: 'Ta bibliothèque' })).toContainText('L’Épée <b>');

    // Dans le lecteur : G pose le signet, B ouvre la grille, l'infobulle le dit.
    await page.route(/\/mangas\/tk(\?|$)/, (r) => r.fulfill({ json: { id: 'tk', title: 'Épée', genres: [], cover: '' } }));
    await page.route(/\/mangas\/tk\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'tk1', chapter: '1' }], total: 1 } }));
    await page.route(/\/chapters\/tk1\/pages/, (r) => r.fulfill({ json: { pages: ['/a.png', '/b.png'], data: ['/a.png', '/b.png'] } }));
    await page.goto('/chapitre.html?manga=tk&chapter=tk1&source=mangadex');
    await expect(page.locator('#btnBookmark')).toBeVisible();
    await page.locator('#btnBookmark').hover();
    await expect(page.locator('.mh-bulle.vue kbd')).toHaveText('G');
    await page.mouse.move(640, 500);
    await expect(page.locator('#btnBookmark')).toHaveAttribute('title', /\(G\)$/);
    await page.keyboard.press('b');
    await expect(page.locator('.reader-grille, #grillePlanches, [aria-label="Toutes les planches"][role="dialog"]').first()).toBeVisible();
});
