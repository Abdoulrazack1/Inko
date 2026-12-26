// DS-02 : un serveur qui accepte la connexion et ne répond pas.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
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

// MOB-37 : un site qui demande d'attendre n'a plus besoin qu'on revienne appuyer.
async function siteOccupe(page, refus) {
    await passerPremierLancement(page, { consentement: true });
    const demandes = [];
    await page.route(/\/mangas\/occupe(\?|$)/, (r) => r.fulfill({ json: { id: 'occupe', title: 'Candide', tags: [], authors: [], cover: '', status: 'completed', langs: ['fr'] } }));
    await page.route(/\/mangas\/occupe\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'occupe-1', chapter: 1, title: 'Chapitre 1', lang: 'fr' }], total: 1 } }));
    await page.route(/\/chapters\/occupe-1\/text/, (r) => {
        demandes.push(Date.now());
        if (demandes.length > refus) return r.fulfill({ json: { title: 'Chapitre 1', content: '<p>Il y avait en Westphalie un jeune garçon.</p>'.repeat(20) } });
        return r.fulfill({ status: 429, headers: { 'Retry-After': '15' }, json: { error: 'La source est momentanément limitée.', code: 'SOURCE_LIMITEE' } });
    });
    await page.clock.install();
    await page.goto('/lecture.html?manga=occupe&chapter=occupe-1&source=novelbin');
    return demandes;
}

test('un site qui limite les demandes : le compte défile, puis le chapitre s’ouvre seul', async ({ page }) => {
    const demandes = await siteOccupe(page, 1);
    const compte = page.locator('.reessai-seul');
    await expect(compte).toHaveText(/^Nouvel essai dans 1[45] s$/);      // ce que le site a demandé, pas moins
    await page.clock.runFor(5000);
    await expect(compte).toHaveText(/^Nouvel essai dans (9|10) s$/);
    expect(demandes.length).toBe(1);
    await page.clock.runFor(12000);
    await expect(page.locator('#novelContent')).toContainText('Westphalie');
    expect(demandes.length).toBe(2);
});

test('l’essai automatique s’arrête quand on choisit soi-même, et après trois fois', async ({ page }) => {
    const demandes = await siteOccupe(page, 99);
    const compte = page.locator('.reessai-seul');
    for (const [i, s] of [15, 30, 60].entries()) {
        await expect(compte).toHaveText(new RegExp(`^Nouvel essai dans ${s - 1}|^Nouvel essai dans ${s}`));
        await page.clock.runFor((s + 1) * 1000);
        await expect.poll(() => demandes.length).toBe(i + 2);
    }
    await expect(page.locator('#novelContent .mh-etat-vide')).toBeVisible();
    await page.clock.runFor(120000);
    await expect(compte).toHaveCount(0);
    expect(demandes.length).toBe(4);
    await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible();
});
