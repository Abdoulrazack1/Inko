// PAGE-05 (sources interrogées, arrêt) et PAGE-01 (blocs de l'accueil).
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('recherche : arrêter garde ce qui est arrivé ; une source écartée n’est plus appelée', async ({ page }) => {
    test.setTimeout(60000);
    await passerPremierLancement(page, { consentement: true });
    const appels = [];
    const src = (id, name) => ({ id, name, type: 'manga', capabilities: ['search'] });
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [src('vite', 'Vite'), src('lente', 'Lente')] }));
    await page.route(/\/api\/sources\/[^/]+\/mangas\/search/, (r) => {
        const id = r.request().url().match(/sources\/([^/]+)/)[1];
        appels.push(id);
        if (id === 'lente') return;                  // ne répond jamais
        return r.fulfill({ json: { results: [{ id: 'm1', title: 'Naruto', cover: '' }], total: 1 } });
    });
    await page.goto('/recherche.html?q=naruto');
    await expect(page.locator('.se-card')).toHaveCount(1, { timeout: 20000 });
    await page.locator('#seArreter').click();
    await expect(page.locator('#seResults')).toContainText('Recherche arrêtée avant la réponse de Lente');
    await expect(page.locator('.se-meilleur')).toHaveCount(1);
    await expect(page.locator('#seArreter')).toBeHidden();

    await page.locator('#seSources summary').click();
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    appels.length = 0;
    await page.getByRole('checkbox', { name: 'Lente' }).uncheck();
    await expect(page.locator('#seSourcesTitre')).toHaveText('1 source sur 2');
    await expect.poll(() => appels.join()).toBe('vite');
    await expect(page.locator('#seResults')).not.toContainText('arrêtée');
    await page.getByRole('checkbox', { name: 'Vite' }).click();       // la dernière : refusé
    await expect(page.getByRole('checkbox', { name: 'Vite' })).toBeChecked();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('accueil : masquer et déplacer un bloc, retrouvé sur un autre appareil', async ({ page }) => {
    test.setTimeout(60000);
    await passerPremierLancement(page, { consentement: true });
    const ordre = () => page.evaluate(() => [...document.querySelectorAll('.home > section')].map((s) => s.id));
    await page.goto('/accueil.html');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    await page.locator('[data-accueil-blocs]').click();
    const monter = page.getByRole('button', { name: 'Monter : Découvrir' });
    // Autant de fois qu’il y a de blocs avant lui.
    for (let i = (await ordre()).indexOf('shelfDecouvrir'); i > 0; i--) await monter.click();
    // L'écriture qui porte le bloc masqué, pas une des précédentes.
    const garde = page.waitForResponse((r) => {
        if (!r.url().includes('/me/settings') || r.request().method() !== 'PUT') return false;
        try { return JSON.parse(JSON.parse(r.request().postData() || '{}').accueilBlocs || '{}').caches?.includes('homeContinue'); } catch (e) { return false; }
    });
    await page.getByRole('checkbox', { name: 'Reprendre la lecture' }).uncheck();
    await garde;
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE.replace('.png', '-2.png') });
    expect((await ordre())[0]).toBe('shelfDecouvrir');
    await expect(page.locator('#homeContinue')).toBeHidden();

    await page.evaluate(() => Object.keys(localStorage).forEach((k) => { if ((k + localStorage[k]).includes('accueilBlocs')) { const v = JSON.parse(localStorage[k]); if (v && typeof v === 'object') { delete v.accueilBlocs; localStorage[k] = JSON.stringify(v); } else localStorage.removeItem(k); } }));
    await page.reload();
    await expect.poll(async () => (await ordre())[0], { timeout: 15000 }).toBe('shelfDecouvrir');
    await expect(page.locator('#homeContinue')).toBeHidden();
    await page.locator('[data-accueil-blocs]').click();
    await page.getByRole('button', { name: 'Rétablir' }).click();
    expect((await ordre())[0]).toBe('homeContinue');
});
