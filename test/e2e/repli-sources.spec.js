// SRC-08 : un chapitre sans pages, ou une source en panne — la même œuvre ailleurs.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });
const planche = `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000"><rect width="700" height="1000" fill="#8cf"/></svg>`;

test('un chapitre vide à la source est lu sur une autre, et le bandeau le dit', async ({ page }) => {
    test.setTimeout(60000);
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/sources(\?|$)/, async (r) => {
        // Rien que la source en défaut et son secours : les autres sources,
        // réelles, étaient interrogées d'abord, et leur lenteur faisait
        // échouer ce test une fois sur quinze en intégration continue.
        const reel = (await (await r.fetch()).json()).filter((x) => x.id === 'weebcentral');
        // Sans les autres vraies sources : interrogées une à une, elles prenaient plus de dix secondes.
        return r.fulfill({ json: [...reel.filter((s) => s.id === 'weebcentral'), { id: 'repli', name: 'Repli', type: 'manga', capabilities: ['search'] }] });
    });
    await page.route(/\/api\/.*\/chapters\/([^/?]+)\/pages/, (r) => r.fulfill({ json: /\/x1\/pages/.test(r.request().url())
        ? { pages: [1, 2, 3].map((n) => ({ url: `https://ailleurs.invalid/${n}.jpg` })) }
        : { pages: [] } }));
    await page.route(/\/api\/sources\/repli\/mangas\/search/, (r) => r.fulfill({ json: { results: [{ id: 'm2', title: 'Série repli' }], total: 1 } }));
    await page.route(/\/api\/.*\/mangas\/m2\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'x1', chapter: '4' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-r\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'c4', chapter: '4' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-r(\?|$)/, (r) => r.fulfill({ json: { id: 'm-r', title: 'Série repli', tags: [], langs: [], cover: '' } }));
    await page.route(/ailleurs\.invalid/, (r) => r.fulfill({ body: planche, contentType: 'image/svg+xml' }));
    await page.goto('/chapitre.html?manga=m-r&chapter=c4&source=weebcentral&page=1');
    await expect(page.locator('#bandeauSecours')).toContainText('n’a pas les pages de ce chapitre');
    await expect(page.locator('#bandeauSecours')).toContainText('Repli');
    await expect.poll(() => page.locator('.reader-page-img.loaded').count()).toBeGreaterThan(0);
    expect(new URL(page.url()).searchParams.get('manga')).toBe('m-r');
});

test('la fiche d’une source en panne propose de chercher l’œuvre ailleurs', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript(() => {
        localStorage.setItem('inko_lib_mirror', JSON.stringify({ at: Date.now(), favs: [{ mangaId: 'm-err', title: 'Série perdue', source: 'weebcentral' }] }));
    });
    await page.route(/\/api\/.*\/mangas\/m-err(\/chapters)?(\?|$)/, (r) => r.fulfill({ status: 503, json: { error: 'La source « weebcentral » ne répond plus', code: 'SOURCE_EN_PAUSE' } }));
    await page.goto('/serie.html?id=m-err&source=weebcentral');
    const lien = page.getByRole('link', { name: 'Chercher « Série perdue » sur les autres sources' });
    await expect(lien).toBeVisible();
    await expect(lien).toHaveAttribute('href', 'recherche.html?q=S%C3%A9rie%20perdue');
});
