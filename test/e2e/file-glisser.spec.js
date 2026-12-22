// DL-04 : ranger la file de téléchargement en la glissant, au clavier, ou par son menu.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

async function remplir(page, theme = 'dark') {
    await figer(page, theme);
    await page.addInitScript(() => {
        if (localStorage.getItem('inko_dl_file_v1')) return;
        localStorage.setItem('inko_dl_file_v1', JSON.stringify({ pause: true, items: [1, 2, 3, 4, 5].map((n) => ({
            chapterId: 'c' + n, mangaId: 'm1', chapterNum: n, mangaTitle: 'Le Passeur de lune', source: 'mangadex', cover: '',
            echecs: n === 4 ? 3 : 0, ...(n === 4 ? { bloque: true, erreur: 'La source ne répond pas' } : {}) })) }));
    });
    await page.goto('/downloads.html');
    await expect(page.locator('.df-rangee')).toHaveCount(5);
}
const ordre = (page) => page.evaluate(() => window.DlFile.liste().map((i) => i.chapterId).join(' '));

test('à la souris : la rangée suit, les autres s’écartent, Échap annule', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await remplir(page);
    const milieu = async (i) => { const b = await page.locator('.df-poignee').nth(i).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const [x, y] = await milieu(3), [, cible] = await milieu(0);
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x, (y + cible) / 2, { steps: 5 });
    await expect(page.locator('.df-rangee.tenue')).toHaveCount(1);
    if (process.env.INKO_CAPTURE) { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.INKO_CAPTURE}-pc.png` }); }
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await ordre(page)).toBe('c1 c2 c3 c4 c5');
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x, cible, { steps: 8 }); await page.mouse.up();
    await expect.poll(() => ordre(page)).toBe('c4 c1 c2 c3 c5');
    await expect(page.locator('.df-titre').first()).toContainText('4');
});

test('au clavier, par le menu, et les échecs relancés d’un coup', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await remplir(page, 'light');
    await page.locator('.df-poignee').first().focus();
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
    expect(await ordre(page)).toBe('c2 c3 c1 c4 c5');
    await expect(page.locator('.df-rangee[data-id="c1"] .df-poignee')).toBeFocused();
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: `${process.env.INKO_CAPTURE}-tel.png` });
    await page.locator('.df-rangee[data-id="c5"] .df-plus').click();
    await page.getByRole('menuitem', { name: 'Télécharger en premier' }).click();
    expect(await ordre(page)).toBe('c5 c2 c3 c1 c4');
    await expect(page.locator('.df-rangee.rate')).toContainText('La source ne répond pas');
    await page.getByRole('button', { name: 'Relancer les échecs' }).click();
    await expect(page.locator('.df-rangee.rate')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test.describe('au doigt', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    test('la poignée déplace, le reste de la rangée fait défiler', async ({ page }) => {
        await remplir(page);
        expect(await page.locator('.df-poignee').first().evaluate((e) => getComputedStyle(e).touchAction)).toBe('none');
        expect(await page.locator('.df-texte').first().evaluate((e) => getComputedStyle(e).touchAction)).toBe('auto');
        const b = await page.locator('.df-poignee').first().boundingBox();
        const cdp = await page.context().newCDPSession(page);
        const x = b.x + 22, pt = (y) => [{ x, y }];
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(b.y + 22) });
        for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(b.y + 22 + i * 16) });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await expect.poll(() => ordre(page)).toBe('c2 c3 c1 c4 c5');
    });
});
