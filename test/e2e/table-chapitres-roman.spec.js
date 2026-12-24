// ROM-09 : la table des chapitres d'un roman, sur le côté, dit ce qui est
// lu, téléchargé et annoté. Roman, lectures et notes sont simulés.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const ID = 'table-romans-e2e';
for (const [nom, width, height] of [['téléphone', 390, 844], ['bureau', 1280, 800]]) test('table des chapitres avec avancement : ' + nom, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await passerPremierLancement(page, { consentement: true });
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'Roman long', genres: [], authors: [], cover: '', status: 'ongoing' } }));
    const results = [3, 2, 1].map((n) => ({ id: 'tr-c' + n, chapter: String(n), title: 'Chapitre ' + n }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results, total: 3 } }));
    await page.route(/\/chapters\/tr-c\d\/text/, (r) => r.fulfill({ json: { title: 'Chapitre 2', content: '<p>Le texte du chapitre.</p>' } }));
    await page.route(/\/me\/read-chapters(\?|$)/, (r) => r.request().method() === 'GET'
        ? r.fulfill({ json: { [ID]: [{ chapterId: 'tr-c1' }] } }) : r.fulfill({ json: { ok: true } }));
    // Une connexion lente : la table s'ouvre avant elle, et compte quand même.
    await page.route(/\/auth\/local/, async (r) => { await new Promise((f) => setTimeout(f, 1200)); await r.fallback(); });
    await page.route(/\/me\/notes\?/, (r) => r.fulfill({ json: { notes: [
        { id: 'a', chapterId: 'tr-c3', body: 'x' }, { id: 'b', chapterId: 'tr-c3', body: 'y' }], total: 2 } }));
    await page.goto(`/lecture.html?manga=${ID}&chapter=tr-c2&source=novelbin`);
    await expect(page.locator('#novelContent')).toContainText('Le texte du chapitre');

    await page.locator('#btnNovelChapitres').click();
    const panneau = page.locator('#novelChapitres');
    await expect(panneau.locator('#ncTitre')).toHaveText('Chapitres · 1 lu sur 3');
    const items = panneau.locator('.novel-chap-item');
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toHaveClass(/lu/);
    await expect(items.nth(0).locator('[aria-label="lu"]')).toHaveCount(1);
    await expect(items.nth(1)).toHaveAttribute('aria-current', 'true');
    await expect(items.nth(2).locator('[aria-label="2 notes"]')).toHaveText('✎2');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // Échap ferme, C rouvre, un clic mène au chapitre.
    await page.keyboard.press('Escape');
    await expect(panneau).toHaveCount(0);
    await page.keyboard.press('c');
    await expect(panneau.locator('.novel-chap-item')).toHaveCount(3);
    await panneau.locator('[data-chap="tr-c3"]').click();
    await page.waitForURL(/chapter=tr-c3/);
});
