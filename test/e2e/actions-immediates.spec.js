// UXD-28 : suivre, noter, marquer lu se voient au clic, et se défont si le serveur refuse.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', locale: 'fr-FR', viewport: { width: 1280, height: 900 } });

const ID = 'vite-e2e';
/** Ouvre une fiche où les écritures attendent `lacher()`, puis répondent `code`. */
async function ouvrir(page, code) {
    let lacher = () => {};
    const porte = new Promise((r) => { lacher = () => r(undefined); });
    const appels = [];
    await passerPremierLancement(page, { consentement: true });
    await page.route(new RegExp(`/sources/[^/]+/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'Vite', description: '', genres: [], authors: [], cover: '' } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [3, 2, 1].map((n) => ({ id: 'vt' + n, chapter: n, title: 'Titre ' + n, lang: 'fr', pages: 20, publishedAt: '2026-01-01' })), total: 3 } }));
    await page.route(/\/api\/(me\/(favorites|library|read-chapters)|ratings)/, async (r) => {
        const q = r.request();
        if (q.method() === 'GET') return r.fallback();
        appels.push(`${q.method()} ${new URL(q.url()).pathname.replace('/api/', '')}`);
        await porte;
        return r.fulfill(code < 400 ? { json: { ok: true } } : { status: code, json: { error: 'Refusé pour ce test' } });
    });
    await page.goto(`/serie.html?id=${ID}&source=mangadex`);
    await expect(page.locator('#btnFavorite')).toBeVisible();
    return { lacher, appels };
}

test('le serveur est lent : tout est déjà à l’écran', async ({ page }) => {
    const { lacher, appels } = await ouvrir(page, 200);
    await page.locator('#btnFavorite').click();
    await expect(page.locator('#btnFavorite')).toHaveClass(/is-in/);
    await page.locator('.serie-status-opt[data-status="planned"]').click();
    await expect(page.locator('.serie-status-opt[data-status="planned"]')).toHaveAttribute('aria-pressed', 'true');
    // La seconde écriture attend la première : elles ne se croisent pas.
    expect(appels).toEqual([expect.stringMatching(/favorites/)]);
    lacher();
    await expect.poll(() => appels.length).toBe(3);
    await expect(page.locator('#btnFavorite')).toHaveClass(/is-in/);
});

test('refusé : la fiche revient comme avant et le dit', async ({ page }) => {
    const { lacher } = await ouvrir(page, 400);
    await page.locator('#btnFavorite').click();
    await expect(page.locator('#btnFavorite')).toHaveClass(/is-in/);
    lacher();
    await expect(page.locator('#btnFavorite')).not.toHaveClass(/is-in/);
    await expect(page.locator('#mh-toasts .toast')).toBeVisible();
});

test('chapitres et note : au clic, puis rendus si le serveur refuse', async ({ page }) => {
    const { lacher } = await ouvrir(page, 400);
    await page.locator('[data-tab="chapitres"]').click();
    await page.locator('.chapter-row').nth(0).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Lu jusqu’ici' }).click();
    await expect(page.locator('.chapter-row--read')).toHaveCount(3);
    await expect(page.locator('.undo-bar')).toBeVisible();
    await page.locator('.rate-hit[data-v="8"]').click();
    await expect(page.locator('#rateHint')).toContainText('4,0/5');
    lacher();
    await expect(page.locator('.chapter-row--read')).toHaveCount(0);
    await expect(page.locator('.undo-bar')).toHaveCount(0);
    await expect(page.locator('#rateHint')).toContainText('Clique une étoile');
    await expect(page.locator('#btnRetirerNote')).toBeHidden();
});
