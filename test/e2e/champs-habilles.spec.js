// Aucun champ laissé au style du navigateur : la recherche des sources était un champ blanc sur fond noir.
const { test, expect } = require('@playwright/test');
const { toutesRubriques } = require('../helpers/e2e');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });

const PAGES = ['accueil', 'catalogue', 'bibliotheque', 'sources', 'downloads', 'historique', 'notifications', 'notes', 'parametres', 'recherche', 'stats', 'import', 'collections', 'aide', 'reference-api', 'suivi', 'profil', 'serie?id=ref-0&source=weebcentral'];
for (const lot of [PAGES.slice(0, 9), PAGES.slice(9)]) test(`les champs suivent le thème : ${lot[0]}…`, async ({ page }) => {
    test.setTimeout(90000);
    await figer(page, 'dark');
    const nus = [];
    for (const p of lot) {
        const [nom, q] = p.split('?');
        await page.goto(`/${nom}.html${q ? '?' + q : ''}`);
        await toutesRubriques(page);
        await page.waitForTimeout(700);
        nus.push(...await page.evaluate((n) => [...document.querySelectorAll('input, select, textarea')].filter((c) => {
            if (/^(checkbox|radio|range|file|hidden|color|submit|button)$/.test(c.type) || !c.checkVisibility({ visibilityProperty: true })) return false;
            const s = getComputedStyle(c), blanc = s.backgroundColor === 'rgb(255, 255, 255)';
            return blanc || (s.borderTopWidth !== '0px' && parseFloat(s.paddingLeft) < 4);
        }).map((c) => `${n} : ${c.id || c.name || c.outerHTML.slice(0, 60)}`), nom));
    }
    expect(nus).toEqual([]);
});

test('la page Sources montre ses sources avant l’entretien', async ({ page }) => {
    await figer(page, 'dark');
    await page.goto('/sources.html');
    await expect(page.locator('.source-card').first()).toBeVisible();
    const haut = (s) => page.locator(s).evaluate((e) => e.getBoundingClientRect().top);
    // UXD-62 : la source en cours d'abord, puis la liste, avant l'entretien.
    expect(await haut('#sourceActuelle')).toBeLessThan(200);
    expect(await haut('#sourcesGrid')).toBeLessThan(560);
    expect(await haut('#depots')).toBeGreaterThan(await haut('#sourcesGrid'));
    // Les actions rares sont derrière « ⋯ », que referme Échap.
    const carte = page.locator('.source-card').first();
    await expect(carte.locator('.source-actions > .btn:visible')).toHaveCount(0);   // la source en cours n'a rien à choisir
    await carte.locator('.source-plus summary').click();
    await expect(carte.getByRole('button', { name: 'Journal' })).toBeVisible();
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    await page.keyboard.press('Escape');
    await expect(carte.getByRole('button', { name: 'Journal' })).toBeHidden();
});
