// LEC-20 : choisir le passage d'une page à l'autre ; il est retenu, et
// « Animations réduites » le coupe.
const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: 'block' });

test('glisser dans le sens de lecture, retenu, coupé par les animations réduites', async ({ page }) => {
    test.setTimeout(90000);
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: [1, 2, 3, 4].map((n) => ({ url: `https://ici.invalid/${n}.jpg` })) } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'c1', chapter: '1' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-tr(\?|$)/, (r) => r.fulfill({ json: { id: 'm-tr', title: 'Série transitions', tags: [], langs: [], cover: '' } }));
    await page.route(/\.invalid/, (r) => r.fulfill({ body: '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000"><rect width="700" height="1000" fill="#fff"/></svg>', contentType: 'image/svg+xml' }));
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    // Les animations observées doivent exister : on ne les coupe pas ici.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const ouvrir = async () => {
        await page.goto('/chapitre.html?manga=m-tr&chapter=c1&source=weebcentral&page=1', { waitUntil: 'domcontentloaded' });
        await page.evaluate(() => document.querySelector('[data-mode="page"]')?.click());
        await expect(page.locator('.page-counter-badge')).toBeAttached();
    };
    // Note la classe d'animation posée sur l'enveloppe à chaque page rendue.
    const suivre = () => page.evaluate(() => {
        window.__anims = [];
        new MutationObserver(() => {
            const w = document.querySelector('#readerPagesArea .reader-page-wrapper');
            if (w) window.__anims.push([...w.classList].find((c) => c.startsWith('reader-anim-')) || '', w.style.getPropertyValue('--glisse-de'));
        }).observe(document.getElementById('readerPagesArea'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    });
    const tourner = (cle) => page.keyboard.press(cle);

    await ouvrir();
    await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true })));
    const panneau = page.locator('#readerSettings');
    await panneau.locator('[data-key="direction"] [data-val="ltr"]').click();
    await panneau.getByRole('tab', { name: 'Gestes' }).click();
    await panneau.locator('[data-key="transition"] [data-val="glisser"]').click();
    await panneau.locator('#rsClose').click();
    await suivre();
    await tourner('ArrowRight');
    await expect(page.locator('.page-counter-badge strong').first()).toHaveText('2');
    await expect.poll(() => page.evaluate(() => window.__anims.flat().join(' '))).toContain('reader-anim-glisser 30%');

    // Retenu à l'ouverture suivante.
    await ouvrir();
    expect(await page.evaluate(() => window.Storage.getPref('reader_transition'))).toBe('glisser');

    // « Animations réduites » : plus aucune animation de page.
    await page.evaluate(() => { window.Storage.setPref('animations', 'reduites'); window.Theme.applyMouvement(); });
    await suivre();
    await tourner('ArrowRight');
    await expect(page.locator('.page-counter-badge strong').first()).toHaveText('2');
    expect(await page.evaluate(() => window.__anims.some(([c]) => c))).toBe(false);
    await page.evaluate(() => { window.Storage.setPref('animations', 'systeme'); window.Storage.setPref('reader_transition', 'aucune'); window.Storage.setPref('reader_direction', 'rtl'); });
});
