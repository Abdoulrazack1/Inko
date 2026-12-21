// DS-02 : un serveur qui accepte la connexion et ne répond pas.
const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
const bloc = (page) => page.locator('.attente-longue');

async function preparer(page, pendantes) {
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    await page.goto('/confidentialite.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.API?.isLoggedIn?.(), null, { timeout: 15000 });
    await page.route(/\/api\//, (r) => { if (/auth\/|health|config|version/.test(r.request().url())) return r.continue(); pendantes.push(r); });
}

test('au bout de dix secondes, la page propose de réessayer', async ({ page, context }) => {
    test.setTimeout(120000);
    await preparer(page, []);
    const pages = ['accueil', 'bibliotheque', 'serie?id=x&source=weebcentral', 'notes', 'stats', 'recherche?q=naruto'];
    await page.close();
    await Promise.all(pages.map(async (p) => {
        const [nom, q] = p.split('?');
        const o = await context.newPage();
        await preparer(o, []);
        await o.goto(`/${nom}.html${q ? '?' + q : ''}`, { waitUntil: 'domcontentloaded' });
        await expect(bloc(o).getByRole('button', { name: 'Réessayer' }), nom).toBeVisible({ timeout: 25000 });
        // Visible ne suffit pas : rien ne doit le recouvrir.
        await bloc(o).getByRole('button').click({ trial: true, timeout: 5000 });
        if (nom === 'accueil' && process.env.INKO_CAPTURE) await o.screenshot({ path: process.env.INKO_CAPTURE });
    }));
});

test('si la réponse finit par arriver, le message s’efface tout seul', async ({ page }) => {
    test.setTimeout(60000);
    const pendantes = [];
    await preparer(page, pendantes);
    await page.goto('/bibliotheque.html', { waitUntil: 'domcontentloaded' });
    await expect(bloc(page)).toBeVisible({ timeout: 25000 });
    await page.unroute(/\/api\//);
    for (const r of pendantes.splice(0)) await r.continue().catch(() => {});
    await expect(bloc(page)).toHaveCount(0, { timeout: 10000 });
});
