// HUB-04, PAGE-12 et PAGE-14 : page introuvable, téléchargements rangés, bilan des sources.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
const largeurOk = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('une adresse inconnue le dit, et propose de chercher', async ({ page, request }) => {
    for (const a of ['/serie/one-piece', '/nimporte.html']) {
        const r = await page.goto(a);
        expect(r.status(), a).toBe(404);
        await expect(page.locator('h1')).toHaveText('Page introuvable');
    }
    expect((await request.get('/rien.png')).status()).toBe(404);
    expect((await request.get('/')).status()).toBe(200);
    await page.goto('/serie/one-piece');
    await expect(page.locator('#introQ')).toHaveValue('one piece');
    expect(await largeurOk(page)).toBe(true);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    await page.getByRole('button', { name: 'Chercher', exact: true }).click();
    await expect(page).toHaveURL(/\/recherche\.html\?q=one(\+|%20)piece/);
});

test('téléchargements : chercher, trier, et garder le tri', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript(() => {
        const charger = () => { if (!window.Downloads) return; window.Downloads.byManga = async () => [
            { mangaId: 'a', mangaTitle: 'Zorro', chapters: [{ chapterId: 'a1', mangaId: 'a', chapterNum: 1, source: 'x', savedAt: Date.now() }] },
            { mangaId: 'b', mangaTitle: 'Élan', chapters: [{ chapterId: 'b1', mangaId: 'b', chapterNum: 1, source: 'x', savedAt: Date.now() - 9e8 }] }]; window.Downloads.count = async () => 2; window.Downloads.sizeByManga = async () => [{ mangaId: 'a', bytes: 9e6 }, { mangaId: 'b', bytes: 1e6 }]; };
        document.addEventListener('DOMContentLoaded', charger, { capture: true, once: true });
    });
    await page.goto('/downloads.html');
    const titres = () => page.locator('#dlBody .dl-group:not([hidden])').evaluateAll((l) => l.map((e) => e.dataset.titre));
    await expect.poll(titres).toEqual(['Zorro', 'Élan']);
    await page.locator('#dlTri').selectOption('titre');
    expect(await titres()).toEqual(['Élan', 'Zorro']);
    await page.locator('#dlCherche').fill('elan');
    expect(await titres()).toEqual(['Élan']);
    await page.locator('#dlCherche').fill('rien');
    await expect(page.locator('#dlTrouve')).toHaveText('Aucune série ne correspond');
    expect(await largeurOk(page)).toBe(true);
    await page.reload();
    await expect(page.locator('#dlTri')).toHaveValue('titre');
    await expect.poll(titres).toEqual(['Élan', 'Zorro']);
});

test('toutes les sources testées, celles en panne d’abord', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/(v1\/)?sources(\?|$)/, (r) => r.fulfill({ json: [1, 2, 3].map((n) => ({ id: 's' + n, name: 'Source ' + n, lang: 'fr', capabilities: ['search'] })) }));
    await page.route(/\/extensions\/s\d\/test/, (r) => r.fulfill({ json: /s3/.test(r.request().url()) ? { ok: false, error: 'délai dépassé' } : { ok: true, ms: 120, count: 4 } }));
    await page.goto('/sources.html');
    await page.locator('#btnTesterTout').click();
    const bilan = page.locator('#bilanSources');
    await expect(bilan.locator('strong')).toHaveText('2 source(s) sur 3 répondent');
    await expect(bilan.locator('li').first()).toContainText('Source 3');
    await expect(bilan.locator('li').first()).toContainText('délai dépassé');
    expect(await largeurOk(page)).toBe(true);
});
