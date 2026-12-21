// ARC-02 — le lecteur dans un vrai navigateur, sources simulées : les fonctions
// sorties de chapitre.js tiennent toujours ensemble.
'use strict';
const { test, expect } = require('@playwright/test');

test.use({ viewport: { width: 1100, height: 900 }, serviceWorkers: 'block' });
const planche = (n) => `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000"><rect width="700" height="1000" fill="#fff"/><text x="200" y="500" font-size="200">${n}</text></svg>`;

async function ouvrir(page, { suivantEnPanne = false } = {}) {
    const erreurs = [], demandes = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => {
        const id = /chapters\/([^/]+)\/pages/.exec(r.request().url())[1];
        demandes.push(id);
        if (id === 'c2' && suivantEnPanne) return r.fulfill({ status: 502, json: { error: 'source muette' } });
        return r.fulfill({ json: { pages: Array.from({ length: 6 }, (_, i) => ({ url: `https://planches.invalid/${id}-${i + 1}.jpg` })) } });
    });
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'c2', chapter: '2' }, { id: 'c1', chapter: '1' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'm-e2e', title: 'Série e2e', tags: [], langs: [], cover: '' } }));
    await page.route(/\/api\/img\?|planches\.invalid/, (r) => r.fulfill({ body: planche('p'), contentType: 'image/svg+xml' }));
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    await page.goto('/chapitre.html?manga=m-e2e&chapter=c1&source=weebcentral&page=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.reader-page-img').first()).toBeVisible({ timeout: 20000 });
    return { erreurs, demandes };
}

test('tourner les pages jusqu’au bout prépare le chapitre suivant', async ({ page }) => {
    const { erreurs, demandes } = await ouvrir(page);
    for (let i = 0; i < 5; i++) await page.evaluate(() => window.navStep?.(1));
    await expect.poll(() => demandes.filter((d) => d === 'c2').length).toBeGreaterThan(0);
    expect(erreurs).toEqual([]);
});

test('un chapitre suivant en panne ne casse pas le changement de page', async ({ page }) => {
    const { erreurs, demandes } = await ouvrir(page, { suivantEnPanne: true });
    await expect.poll(() => demandes.filter((d) => d === 'c2').length).toBeGreaterThan(0);
    await page.waitForTimeout(300);
    for (let i = 0; i < 5; i++) { await page.evaluate(() => window.navStep?.(1)); await page.waitForTimeout(150); }
    expect(erreurs).toEqual([]);
});

test('signet, réglages et modes : aucune erreur', async ({ page }) => {
    const { erreurs } = await ouvrir(page);
    await page.keyboard.press('b');
    await expect(page.locator('#signetNote')).toBeVisible();
    await page.keyboard.press('Escape');
    for (const mode of ['double', 'scroll', 'page']) {
        await page.locator(`[data-mode="${mode}"]`).first().click();
        await expect(page.locator('.reader-page-img').first()).toBeVisible();
    }
    expect(erreurs).toEqual([]);
});

test('clavier, miniatures, barre d’outils et passage au chapitre suivant', async ({ page }) => {
    const { erreurs } = await ouvrir(page);
    // Un manga se lit de droite à gauche : ← avance.
    const url = () => new URL(page.url()).searchParams;
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('body')).toContainText(/2\s*\/\s*6/);
    // Jusqu'au bout, puis deux fois de plus : l'écran de transition, puis le chapitre 2.
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#chapTransition')).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => url().get('chapter')).toBe('c2');
    expect(erreurs).toEqual([]);
});
