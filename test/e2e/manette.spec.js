// LEC-18 : lire à la manette — la croix tourne les pages, les gâchettes
// changent de chapitre. La manette est simulée (navigator.getGamepads).
const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: 'block' });
const planche = `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000"><rect width="700" height="1000" fill="#eee"/></svg>`;

test('la croix tourne la page, la gâchette ouvre le chapitre suivant, la télécommande aussi', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: Array.from({ length: 6 }, (_, i) => ({ url: `https://mn.invalid/${i + 1}.jpg` })) } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'mn1', chapter: '1' }, { id: 'mn2', chapter: '2' }, { id: 'mn3', chapter: '3' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-mn(\?|$)/, (r) => r.fulfill({ json: { id: 'm-mn', title: 'Série manette', tags: [], langs: [], cover: '' } }));
    await page.route(/\.invalid/, (r) => r.fulfill({ body: planche, contentType: 'image/svg+xml' }));
    await page.addInitScript(() => {
        localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1');
        const boutons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
        window.__manette = { id: 'Manette de test (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', buttons: boutons, axes: [0, 0, 0, 0] };
        window.__appuyer = (i, oui) => { boutons[i] = { pressed: oui, value: oui ? 1 : 0 }; };
        navigator.getGamepads = () => [window.__manette];
    });
    await page.goto('/chapitre.html?manga=m-mn&chapter=mn2&source=weebcentral&page=1', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.querySelector('[data-mode="page"]')?.click());
    await expect(page.locator('.page-counter-badge')).toBeAttached();
    // Sens de lecture de gauche à droite : « ▶ » est la page suivante.
    await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true })));
    await page.locator('#readerSettings [data-key="direction"] [data-val="ltr"]').click();
    await page.locator('#rsClose').click();
    const numero = page.locator('.page-counter-badge strong').first();
    await expect(numero).toHaveText('1');

    // L’annonce arrive au branchement.
    await page.evaluate(() => window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: window.__manette })));
    await expect(page.locator('.mh-toast, .toast').filter({ hasText: 'Manette de test' }).first()).toBeVisible();

    await page.evaluate(() => window.__appuyer(15, true));
    await expect(numero).toHaveText('2');
    await page.evaluate(() => window.__appuyer(15, false));
    await page.waitForTimeout(100);
    await page.evaluate(() => window.__appuyer(15, true));
    await expect(numero).toHaveText('3');
    await page.evaluate(() => window.__appuyer(15, false));
    await page.evaluate(() => window.__appuyer(14, true));
    await expect(numero).toHaveText('2');
    await page.evaluate(() => window.__appuyer(14, false));

    // Touche « piste suivante » d’une télécommande : chapitre suivant.
    await page.keyboard.press('MediaTrackNext');
    await expect(page).toHaveURL(/chapter=mn3/);
});
