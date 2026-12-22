// LEC-02 : choisir où toucher pour tourner la page.
const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test('plan à la première ouverture, puis gabarit choisi et retenu', async ({ page }) => {
    test.setTimeout(90000);
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: [1, 2, 3, 4, 5].map((n) => ({ url: `https://ici.invalid/${n}.jpg` })) } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'c1', chapter: '1' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-zo(\?|$)/, (r) => r.fulfill({ json: { id: 'm-zo', title: 'Série zones', tags: [], langs: [], cover: '' } }));
    await page.route(/\.invalid/, (r) => r.fulfill({ body: '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000"><rect width="700" height="1000" fill="#fff"/></svg>', contentType: 'image/svg+xml' }));
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    const ouvrir = async () => {
        await page.goto('/chapitre.html?manga=m-zo&chapter=c1&source=weebcentral&page=2', { waitUntil: 'domcontentloaded' });
        await page.evaluate(() => document.querySelector('[data-mode="page"]')?.click());
        await expect(page.locator('.page-counter-badge')).toBeAttached();
    };
    const numero = () => page.locator('.page-counter-badge strong').first().textContent();
    const toucher = async (x, y) => { const b = await page.locator('#readerPagesArea').boundingBox(); await page.touchscreen.tap(b.x + b.width * x, Math.min(b.y + b.height * y, 830)); };

    await ouvrir();
    const plan = page.locator('.zones-presentation');
    await expect(plan).toBeVisible();
    await expect(plan).toContainText('Suivante');
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    await toucher(0.5, 0.5);                       // le plan s'efface au premier toucher
    await expect(plan).toHaveCount(0);

    await page.evaluate(() => window.MH.lecteur?.reglages?.() || document.getElementById('btnReglages')?.click() || document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true })));
    const panneau = page.locator('#readerSettings');
    await panneau.getByRole('tab', { name: 'Gestes' }).click();
    // Chaque gabarit se choisit sur son dessin.
    await expect(panneau.locator('[data-plan="cotes"] .zone-plan')).toHaveCount(2);
    await panneau.locator('[data-key="zones"] [data-val="liseuse"]').click();
    await expect(panneau.locator('[data-val="liseuse"]')).toHaveAttribute('aria-pressed', 'true');
    if (process.env.INKO_CAPTURE) { await page.screenshot({ path: process.env.INKO_CAPTURE.replace('.png', '-2.png') }); }
    await panneau.locator('#rsClose').click();

    const avant = +await numero();
    await page.waitForTimeout(400);
    await toucher(0.55, 0.6);                      // le milieu avance, en liseuse
    await expect.poll(async () => +await numero()).toBe(avant + 1);
    await page.waitForTimeout(400);
    await toucher(0.1, 0.6);
    await expect.poll(async () => +await numero()).toBe(avant);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.page-zone')).toHaveCount(2);
    await expect(page.locator('.zones-presentation')).toHaveCount(0);
    expect(await page.locator('.page-zone').last().getAttribute('style')).toContain('width:70%');
});
