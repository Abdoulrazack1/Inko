// LEC-19 : le mode liseuse pour écrans à encre électronique — noir sur
// blanc, aucune animation, et un éclair noir à chaque page tournée. Rien
// n'est écrit dans la base de test.
const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: 'block' });
const planche = `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000"><rect width="700" height="1000" fill="#eee"/></svg>`;

test('le mode liseuse se règle, coupe les animations et fait un éclair à chaque page', async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 800 });
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: Array.from({ length: 4 }, (_, i) => ({ url: `https://en.invalid/${i + 1}.jpg` })) } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'en1', chapter: '1' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-en(\?|$)/, (r) => r.fulfill({ json: { id: 'm-en', title: 'Série liseuse', tags: [], langs: [], cover: '' } }));
    await page.route(/\.invalid/, (r) => r.fulfill({ body: planche, contentType: 'image/svg+xml' }));
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    // Le réglage reste dans le navigateur de ce test : rien n'est écrit dans
    // les réglages du compte de test, que les specs suivantes relisent.
    await page.route(/\/me\/settings$/, (r) => (r.request().method() === 'PUT' ? r.fulfill({ json: { ok: true } }) : r.continue()));

    await page.goto('/parametres.html#lecture', { waitUntil: 'domcontentloaded' });
    await page.locator('#segEncre [data-val="oui"]').evaluate((b) => b.click());
    await expect(page.locator('html')).toHaveAttribute('data-encre', '');
    await expect(page.locator('link#feuilleEncre')).toHaveAttribute('href', /encre\.css$/);
    // Plus aucune transition : la feuille l'interdit partout.
    const transition = await page.locator('#segEncre [data-val="oui"]').evaluate((b) => getComputedStyle(b).transitionDuration);
    expect(transition.split(',').every((d) => parseFloat(d) === 0)).toBe(true);

    await page.goto('/chapitre.html?manga=m-en&chapter=en1&source=weebcentral', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-encre', '');
    await page.evaluate(() => document.querySelector('[data-mode="page"]')?.click());
    await expect(page.locator('.page-counter-badge')).toBeAttached();
    await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true })));
    await page.locator('#readerSettings [data-key="direction"] [data-val="ltr"]').click();
    await page.locator('#rsClose').click();
    const numero = page.locator('.page-counter-badge strong').first();
    await expect(numero).toHaveText(/^\d+$/);
    const avant = Number(await numero.textContent());
    // Le réglage du sens a lui-même redessiné la page : on attend la fin de cet éclair-là.
    await expect(page.locator('.encre-eclair')).toHaveCount(0);
    await page.evaluate(() => {
        window.__eclairs = 0;
        new MutationObserver((m) => m.forEach((x) => x.addedNodes.forEach((n) => { if (n.classList?.contains('encre-eclair')) window.__eclairs++; })))
            .observe(document.documentElement, { childList: true, subtree: true });
    });
    await page.keyboard.press(avant < 4 ? 'ArrowRight' : 'ArrowLeft');
    await expect(numero).toHaveText(String(avant < 4 ? avant + 1 : avant - 1));
    await expect.poll(() => page.evaluate(() => window.__eclairs)).toBeGreaterThan(0);
    // L'éclair est bref : il s'efface de lui-même.
    await expect(page.locator('.encre-eclair')).toHaveCount(0);
});
