// Les pages se tiennent : même bord gauche sur PC, et des icônes de l'app à la
// place des emojis (qui changent de dessin et de couleur selon l'appareil).
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

for (const largeur of [1100, 1440, 1920]) {
    test(`toutes les pages commencent au même endroit, à ${largeur} px`, async ({ page }) => {
        test.setTimeout(90_000);
        await figer(page, 'dark');
        await page.setViewportSize({ width: largeur, height: 900 });
        const bords = {};
        for (const p of ['bibliotheque', 'stats', 'notes', 'downloads', 'notifications', 'import', 'sources', 'historique', 'versions', 'suivi', 'parametres']) {
            await page.goto(`/${p}.html`, { waitUntil: 'load' });
            bords[p] = await page.locator(p === 'parametres' ? '#setSommaire' : 'main h1').first()
                .evaluate((e) => Math.round(e.getBoundingClientRect().left));
        }
        const v = Object.values(bords);
        expect(Math.max(...v) - Math.min(...v), JSON.stringify(bords)).toBeLessThanOrEqual(8);
    });
}

test('ni les états vides, ni les actions, ni les badges ne portent d’emoji', async ({ page }) => {
    test.setTimeout(60_000);
    await figer(page, 'light');
    await page.setViewportSize({ width: 390, height: 844 });
    for (const p of ['import', 'notifications', 'stats', 'profil', 'downloads', 'catalogue']) {
        await page.goto(`/${p}.html`, { waitUntil: 'networkidle' });
        const emojis = await page.locator('main').evaluate((m) => (m.innerText.match(/[\u{1F000}-\u{1FAFF}\u231A-\u23FF\u26A0]/gu) || []));
        expect(emojis, p).toEqual([]);
    }
});

test('profil au téléphone : le nom à côté de l’avatar, trois chiffres sur une rangée, une icône par section', async ({ page }) => {
    await figer(page, 'light');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/profil.html', { waitUntil: 'load' });
    await expect(page.locator('.sidebar-nav-icon svg')).toHaveCount(await page.locator('.sidebar-nav-item').count());
    const boite = (s) => page.locator(s).evaluateAll((es) => es.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, b: r.bottom }; }));
    const [avatar] = await boite('.profil-avatar'), [nom] = await boite('.profil-name'), chiffres = await boite('.profil-stat-num');
    expect(nom.y).toBeLessThan(avatar.b);
    expect(nom.x).toBeGreaterThan(avatar.x + 60);
    expect(new Set(chiffres.map((c) => Math.round(c.y))).size).toBe(1);
    // La dernière lecture se voit sans défiler.
    expect((await boite('.last-read-card'))[0].y).toBeLessThan(420);
});

test('au téléphone, toutes les pages ont la même marge de 16 px', async ({ page }) => {
    test.setTimeout(90_000);
    await figer(page, 'light');
    await page.setViewportSize({ width: 390, height: 844 });
    const bords = {};
    for (const [p, s] of Object.entries({
        accueil: 'main h1', catalogue: '.results-count', bibliotheque: '.lib2-toolbar', recherche: '.se-sub', stats: '.st-panel',
        parametres: '.set-chercher', collections: '.lists-subtitle', historique: '.hi-sous', notes: '.jr-sub', downloads: '.dl-reglages',
        sources: '.sources-wrap .btn', profil: '.profil-layout .card', import: '.im-drop', versions: '.ve-sous', connexion: 'main h1',
    })) {
        await page.goto(`/${p}.html`, { waitUntil: 'load' });
        const el = page.locator(s).filter({ visible: true }).first();
        await expect(el, p).toBeVisible();
        bords[p] = await el.evaluate((e) => Math.round(e.getBoundingClientRect().left));
    }
    expect(Object.entries(bords).filter(([, x]) => x !== 16)).toEqual([]);
});
