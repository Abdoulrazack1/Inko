// PAGE-03/04 : filtres par source, retour à sa place. PAGE-07 : compléter une liste.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });
const src = (id, name) => ({ id, name, type: 'manga', capabilities: ['search', 'popular'] });

test('catalogue : retour à la même hauteur, et des filtres par source', async ({ page }) => {
    test.setTimeout(60000);
    await passerPremierLancement(page, { consentement: true });
    const recherches = [];
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [src('mangadex', 'Une'), src('weebcentral', 'Deux')] }));
    await page.route(/\/api\/(sources\/[^/]+\/)?mangas\/(search|popular)/, (r) => {
        const u = new URL(r.request().url()), de = +(u.searchParams.get('offset') || 0);
        if (u.pathname.endsWith('search')) recherches.push(u.pathname + u.search);
        return r.fulfill({ json: { total: 96, results: Array.from({ length: 24 }, (_, i) => ({ id: 'm' + (de + i), title: 'Série ' + (de + i), author: 'A', status: 'ongoing', tags: ['x'], cover: '' })) } });
    });
    await page.goto('/catalogue.html');
    const cartes = page.locator('#resultsGrid [data-id], #resultsGrid .manga-card');
    await expect(page.locator('#resultsGrid')).toContainText('Série 23');
    while (!(await page.locator('#resultsGrid').innerText()).includes('Série 71')) {
        await page.locator('#catLoadMore').scrollIntoViewIfNeeded();
        await page.waitForTimeout(150);
    }
    const n = await cartes.count();
    const cible = page.locator('#resultsGrid').getByText('Série 60', { exact: true }).first();
    await cible.scrollIntoViewIfNeeded();
    const y = await page.evaluate(() => scrollY);
    expect(y).toBeGreaterThan(500);
    const avant = recherches.length;
    await page.evaluate(() => { location.href = '/confidentialite.html'; });
    await page.waitForURL(/confidentialite/);
    await page.goBack();
    await expect(cible).toBeInViewport();
    expect(await cartes.count()).toBeGreaterThanOrEqual(n);
    await page.waitForTimeout(2500);
    await expect(cible).toBeInViewport();
    expect(recherches.length).toBe(avant);

    // Un filtre posé chez « Une » ne suit pas chez « Deux », et revient avec « Une ».
    await page.goto('/catalogue.html');
    await expect(page.locator('#resultsGrid')).toContainText('Série 0');
    await page.locator('[data-src]').filter({ hasText: 'Une' }).click();
    await expect.poll(() => recherches.at(-1)).toContain('mangadex');
    await page.evaluate(() => document.querySelector('#filterStatus [data-status]').click());
    await expect.poll(() => recherches.at(-1)).toContain('status=');
    await page.locator('[data-src]').filter({ hasText: 'Deux' }).click();
    await expect.poll(() => recherches.at(-1)).toContain('weebcentral');
    expect(recherches.at(-1)).not.toContain('status=');
    await page.locator('[data-src]').filter({ hasText: 'Une' }).click();
    await expect.poll(() => recherches.at(-1)).toContain('status=');
    await expect(page.locator('#filterStatus [data-status].active')).toHaveCount(1);
});

test('liste : ajouter, trier, modifier', async ({ page }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width: 390, height: 844 });
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [src('vite', 'Vite')] }));
    await page.route(/\/api\/sources\/vite\/mangas\/search/, (r) => r.fulfill({ json: { results: [{ id: 'z1', title: 'Zèbre', cover: '' }, { id: 'a1', title: 'Abeille', cover: '' }], total: 2 } }));
    await page.goto('/collections.html');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    const id = await page.evaluate(async () => (await API.me.createList({ name: 'Essai' })).id);
    await page.goto('/collection-detail.html?id=' + id);
    await page.locator('#cdAjouter').click();
    await page.locator('#loChamp').fill('animal');
    await page.getByRole('button', { name: 'Ajouter : Zèbre' }).click();
    await expect(page.locator('.lo-deja')).toHaveCount(1);
    await page.getByRole('button', { name: 'Ajouter : Abeille' }).click();
    await expect(page.locator('.lo-deja')).toHaveCount(2);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    await page.getByRole('button', { name: 'Terminé', exact: true }).click();
    await page.reload();
    const titres = page.locator('.cd-serie-card-title');
    await expect(titres).toHaveText(['Zèbre', 'Abeille']);
    await page.locator('#cdTri').selectOption('titre');
    await expect(titres).toHaveText(['Abeille', 'Zèbre']);
    await page.locator('#cdPlus').click();
    await page.getByRole('menuitem', { name: 'Modifier' }).click();
    await page.locator('#loDesc').fill('Des bêtes <b>rayées</b>');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('.cd-desc')).toHaveText('Des bêtes <b>rayées</b>');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.waitForTimeout(400);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE.replace('.png', '-2.png') });
    await page.evaluate((x) => API.me.deleteList(x), id);
});
