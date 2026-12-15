// DS-06 : 1 200 chapitres, et seules les rangées proches de l'écran existent.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const N = 1200;
// Au téléphone, la colonne latérale passe SOUS la liste : le bas de la page
// n'est pas le bas de la liste.
const finDeListe = () => {
    const l = /** @type {HTMLElement} */ (document.getElementById('chapsList'));
    window.scrollTo(0, l.getBoundingClientRect().bottom + window.scrollY - window.innerHeight + 20);
};

async function ouvrirSerie(page) {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/sources\/[^/]+\/mangas\/longue-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'longue-e2e', title: 'Très longue série', description: '', genres: [], authors: [], cover: '' } }));
    const results = Array.from({ length: N }, (_, k) => ({ id: 'v' + (N - k), chapter: N - k, title: 'Titre ' + (N - k), lang: 'fr', pages: 20, publishedAt: '2026-01-01' }));
    await page.route(/\/mangas\/longue-e2e\/chapters/, (r) => r.fulfill({ json: { results, total: N } }));
    await page.goto('/serie.html?id=longue-e2e&source=mangadex');
    await page.locator('[data-tab="chapitres"]').click();
    await expect(page.locator('#chapCount')).toHaveText(String(N));
}

for (const [nom, width, height] of [['téléphone', 390, 844], ['bureau', 1280, 800]]) {
    test('une très longue liste de chapitres reste légère : ' + nom, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await ouvrirSerie(page);
        const rangees = page.locator('#chapsList .chapter-row');
        const posees = await rangees.count();
        expect(posees).toBeGreaterThan(5);
        expect(posees).toBeLessThan(150);

        // La barre de défilement dit vrai : la liste a la hauteur des 1 200.
        const h = await page.locator('#chapsList').evaluate((l) => l.getBoundingClientRect().height);
        const rangee = await rangees.first().evaluate((r) => r.getBoundingClientRect().height);
        expect(Math.abs(h - rangee * N)).toBeLessThan(rangee);

        // Tout en bas : le chapitre 1 est là, à sa place.
        await page.evaluate(finDeListe);
        await expect(page.locator('.chapter-row[data-chap="v1"]')).toBeInViewport();
        expect(await rangees.count()).toBeLessThan(150);

        // Le filtre et le tri passent par la même liste.
        await page.locator('#chapSearch, .chap-search input, input[placeholder*="chapitre" i]').first().fill('1150');
        await expect(rangees).toHaveCount(1);
        await page.locator('#chapSearch, .chap-search input, input[placeholder*="chapitre" i]').first().fill('');
        await expect(page.locator('#chapCount')).toHaveText(String(N));
    });
}

test('au clavier, Tab traverse la liste au-delà des rangées posées', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await ouvrirSerie(page);
    const derniere = page.locator('#chapsList .chapter-row').last();
    const i = Number(await derniere.getAttribute('data-lv-i'));
    // Le dernier arrêt de la dernière rangée posée.
    await derniere.locator('button').last().focus();
    await page.keyboard.press('Tab');
    const ici = () => page.evaluate(() => document.activeElement?.closest('[data-lv-i]')?.getAttribute('data-lv-i'));
    expect(await ici()).toBe(String(i + 1));
    await page.keyboard.press('Shift+Tab');
    expect(await ici()).toBe(String(i));
    // Le focus survit au défilement.
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(200);
    expect(await ici()).toBe(String(i));
});

test('« Tout sélectionner » prend les 1 200, posés ou non', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await ouvrirSerie(page);
    await page.locator('#chapSelect').click();
    await page.locator('[data-sel="tous"]').click();
    await expect(page.locator('.chap-selection-n')).toHaveText(`${N} chapitres`);
    // Les rangées posées plus tard arrivent déjà choisies.
    await page.evaluate(finDeListe);
    await expect(page.locator('.chapter-row[data-chap="v1"]')).toHaveClass(/choisi/);
});
