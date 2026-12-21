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

test('notifications au téléphone : les boutons tiennent deux par ligne, de même largeur', async ({ page }) => {
    await figer(page, 'light');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/notifications.html', { waitUntil: 'load' });
    const l = await page.locator('.nt-actions .btn:visible').evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().width)));
    expect(new Set(l).size).toBe(1);
});
