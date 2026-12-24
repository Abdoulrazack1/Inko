// STA-03 : lire un roman ou un fichier à soi compte autant que lire un manga.
// L'horloge de la page est avancée à la main ; les envois sont interceptés.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block' });

/** Ce que la page envoie à `/me/temps-lecture`, sans rien écrire. */
async function ecouter(page) {
    const envois = [];
    await page.route(/\/me\/temps-lecture$/, (r) => {
        if (r.request().method() !== 'POST') return r.fallback();
        envois.push(r.request().postDataJSON());
        return r.fulfill({ status: 204 });
    });
    return envois;
}
async function uneTranche(page, envois, attendu) {
    await page.clock.fastForward(31000);
    await expect.poll(() => envois.length).toBe(1);
    expect(envois[0]).toMatchObject(attendu);
    expect(envois[0].secondes).toBeGreaterThanOrEqual(28);
    expect(envois[0].secondes).toBeLessThan(60);
}

test('un roman : la tranche part, avec sa série', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const envois = await ecouter(page);
    await page.route(/\/mangas\/temps-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'temps-e2e', title: 'La caravane', genres: [], authors: [], cover: '' } }));
    await page.route(/\/mangas\/temps-e2e\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'r1', chapter: '1', title: 'Un' }], total: 1 } }));
    await page.route(/\/chapters\/r1\/text/, (r) => r.fulfill({ json: { title: 'Un', content: '<p>La caravane reprit sa marche.</p>'.repeat(60) } }));
    await page.route(/\/me\/(progress|read-chapters)/, (r) => r.fulfill({ json: {} }));
    await page.clock.install();
    await page.goto('/lecture.html?manga=temps-e2e&chapter=r1&source=novelbin');
    await expect(page.locator('#novelContent')).toContainText('caravane');
    await uneTranche(page, envois, { mangaId: 'temps-e2e', source: 'novelbin' });
});

test('un manga : toujours compté', async ({ page }) => {
    await figer(page, 'light');
    const envois = await ecouter(page);
    await page.clock.install();
    await page.goto('/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1');
    await expect(page.locator('.reader-page-img').first()).toBeVisible();
    await uneTranche(page, envois, { mangaId: 'ref-0', source: 'weebcentral' });
});

test('en lecture privée, rien ne part ; en la quittant, seule la suite compte', async ({ page }) => {
    await figer(page, 'light');
    const envois = await ecouter(page);
    await page.addInitScript(() => { if (!sessionStorage.getItem('inko_incognito')) sessionStorage.setItem('inko_incognito', '1'); });
    await page.clock.install();
    await page.goto('/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1');
    await expect(page.locator('.reader-page-img').first()).toBeVisible();
    await page.clock.fastForward(50000);
    await page.keyboard.press('ArrowRight');
    await page.clock.fastForward(20000);
    // Rien n'est parti, même en mettant l'onglet de côté.
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    expect(envois).toEqual([]);
    await page.keyboard.press('Shift');          // le geste qui précède le clic sur « Quitter »
    await page.evaluate(() => window.MH.setIncognito(false));
    await uneTranche(page, envois, { mangaId: 'ref-0' });
});

test('une série privée : son temps ne part pas, celui des autres si', async ({ page }) => {
    await figer(page, 'light');
    const envois = await ecouter(page);
    await page.addInitScript(() => sessionStorage.setItem('inko_incognito_series', JSON.stringify(['ref-0'])));
    await page.clock.install();
    await page.goto('/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1');
    await expect(page.locator('.reader-page-img').first()).toBeVisible();
    await page.clock.fastForward(65000);
    expect(envois).toEqual([]);
    // Tout envoi qui nomme cette série prévient aussi le hub.
    const entete = async (mangaId) => {
        const attente = page.waitForRequest((r) => r.method() === 'POST' && /\/me\/favorites$/.test(r.url()));
        await page.evaluate((id) => { window.API.me.addFavorite(id, { source: 'weebcentral', title: 'x' }).catch(() => {}); }, mangaId);
        return (await attente).headers()['x-inko-private'];
    };
    expect(await entete('ref-0')).toBe('1');
    expect(await entete('ref-1')).toBeUndefined();
});

test('un fichier importé : compté, sous « fichier »', async ({ page }) => {
    test.setTimeout(60000);
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/import.html');
    await page.locator('#imFile').setInputFiles([{ name: 'temps.md', mimeType: 'text/markdown', buffer: Buffer.from('# Livre du temps\n\n' + 'La caravane reprit sa marche.\n\n'.repeat(60)) }]);
    await expect(page.locator('.im-q-item.ok')).toHaveCount(1, { timeout: 30000 });
    const id = await page.evaluate(async () => { const l = await window.API.local.list(); return (l.items || l).find((x) => (x.title || '').includes('Livre du temps')).id; });
    try {
        const envois = await ecouter(page);
        await page.clock.install();
        await page.goto(`/localreader.html?id=${encodeURIComponent(id)}&type=epub`);
        await expect(page.locator('#lrText')).toContainText('caravane');
        await uneTranche(page, envois, { mangaId: String(id), source: 'fichier' });
    } finally { await page.evaluate((i) => window.API.local.remove(i), id).catch(() => {}); }
});
