// UXD-20 : tablettes et téléphones couchés — la double page à plat, une page lisible en paysage, un roman sur deux colonnes.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', hasTouch: true, isMobile: true });

const TEXTE = Array.from({ length: 30 }, () => `<p>${'Le passeur attendait au bord du lac, et la brume montait entre les roseaux. '.repeat(6)}</p>`).join('');
const lecteur = async (page, n = 1) => {
    await figer(page, 'dark');
    await page.addInitScript(() => { try { localStorage.setItem('inko_astuces_vues', '["chapitre","lecture"]'); } catch (e) { /* stockage indisponible */ } });
    await page.goto(`/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=${n}`, { waitUntil: 'load' });
    await expect(page.locator('.reader-page-img.loaded').first()).toBeVisible();
};

test.describe('tablette', () => {
    test.use({ viewport: { width: 1180, height: 820 }, screen: { width: 1180, height: 820 } });

    test('à plat, le manga s’ouvre en double page, sous une seule barre de 44 px', async ({ page }) => {
        await lecteur(page);
        await expect(page.locator('.reader-spread .reader-page-img')).toHaveCount(2);
        await expect(page.locator('#readerModebar')).toBeHidden();
        const vus = await page.locator('#readerToolbar :is(a, button, select):visible').evaluateAll((es) => es.map((e) => [e.id || e.className, Math.round(e.getBoundingClientRect().height)]));
        expect(vus.map((v) => v[0])).toEqual(['toolbar-back', 'btnChapTiroir', 'btnBookmark', 'btnNotes', 'btnDownload', 'btnFullscreen', 'btnReaderSettings', 'btnReaderMore']);
        for (const [nom, h] of vus) expect(h, String(nom)).toBeGreaterThanOrEqual(44);
        await page.locator('#btnReaderSettings').tap();
        await expect(page.locator('#readerSettings [data-key="mode"] [data-val="double"]')).toHaveAttribute('aria-pressed', 'true');
        await page.locator('#readerSettings [data-key="mode"] [data-val="page"]').tap();
        await expect(page.locator('.reader-spread')).toHaveCount(0);
    });

    test('un roman en pages s’ouvre sur deux colonnes, et sa fin mène au chapitre suivant', async ({ page }) => {
        await figer(page, 'light');
        await page.route(/\/chapters\/[^/]+\/text/, (r) => r.fulfill({ json: { title: 'La lampe', content: TEXTE } }));
        await page.addInitScript(() => localStorage.setItem('inko_astuces_vues', '["lecture"]'));
        await page.goto('/lecture.html?manga=ref-0&chapter=c1&source=gutenberg', { waitUntil: 'load' });
        await page.locator('#btnNovelSettings').tap();
        await page.getByRole('tab', { name: 'Lecture' }).tap();
        await page.getByRole('button', { name: 'Pages' }).tap();
        await page.locator('#rsClose, .rs-close').first().tap();
        const colonnes = await page.locator('#novelContent').evaluate((c) => {
            const b = c.getBoundingClientRect();
            return new Set([...c.querySelectorAll('p')].flatMap((p) => [...p.getClientRects()]).filter((r) => r.left >= b.left && r.right <= b.right + 1).map((r) => Math.round(r.left))).size;
        });
        expect(colonnes).toBe(2);
        const droite = { position: { x: 1120, y: 400 } };
        const zone = page.locator('#novelWrap');
        await zone.tap(droite);
        await expect.poll(() => page.locator('#novelContent').evaluate((c) => c.scrollLeft)).toBeGreaterThan(400);
        await page.locator('#novelContent').evaluate((c) => { c.style.scrollBehavior = 'auto'; c.scrollLeft = c.scrollWidth; });
        await page.mouse.click(1120, 400);
        await page.keyboard.press('ArrowRight');
        await expect(page.locator('.novel-suite')).toBeInViewport();
    });
});

test.describe('tablette debout', () => {
    test.use({ viewport: { width: 820, height: 1180 }, screen: { width: 820, height: 1180 } });
    test('une seule page, entière, sous une seule barre', async ({ page }) => {
        await lecteur(page);
        await expect(page.locator('.reader-spread')).toHaveCount(0);
        const r = await page.locator('.reader-page-img').first().boundingBox();
        expect(r.y).toBeGreaterThan(40);
        expect(r.y + r.height).toBeLessThanOrEqual(1181);
        await expect(page.locator('#readerModebar')).toBeHidden();
    });
});

test.describe('téléphone couché', () => {
    test.use({ viewport: { width: 844, height: 390 }, screen: { width: 844, height: 390 } });

    test('la page prend la largeur ; « suite » descend, puis tourne', async ({ page }) => {
        await lecteur(page);
        const image = page.locator('.reader-page-img').first();
        expect((await image.boundingBox()).width).toBeGreaterThan(780);
        const etat = () => page.evaluate(() => [document.getElementById('readerPagesArea').scrollTop > 0, +document.querySelector('.reader-page-img').dataset.idx]);
        await expect(page.locator('#readerToolbar')).toHaveClass(/chrome-cache/);   // la barre laisse la place
        await page.touchscreen.tap(60, 200);
        await expect.poll(etat).toEqual([true, 0]);
        // Assez de touches pour descendre au bas de la page, puis la tourner.
        await expect.poll(async () => { await page.touchscreen.tap(60, 200); return (await etat())[1]; }, { intervals: [600] }).toBe(1);
        await expect.poll(() => page.locator('#readerPagesArea').evaluate((a) => a.scrollTop), { timeout: 1000, intervals: [50] }).toBe(0);
    });

    test('décochée, l’option rend la page entière', async ({ page }) => {
        await lecteur(page);
        await page.locator('#btnReaderSettings').tap();
        await page.getByRole('switch', { name: /Page large en paysage/ }).uncheck();
        await expect.poll(async () => (await page.locator('.reader-page-img').first().boundingBox()).height).toBeLessThanOrEqual(391);
    });
});
