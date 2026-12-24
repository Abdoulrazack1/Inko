// BIB-01 : 10 000 séries. La grille ne pose que ce qui se voit, et rien ne se perd :
// longueur de la page, dernière série, focus, sélection, sections, tableau, étagère.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block' });

const N = 10000;
const MOTS = ['Lune', 'Sabre', 'Encre', 'Vent', 'Minuit', 'Atelier', 'Brume', 'Papier', 'Orage', 'Jardin', 'Écho', 'Zone', 'Kaze', 'Rue', 'Hiver', 'Fleuve'];
const FAVS = Array.from({ length: N }, (_, i) => ({ mangaId: 's-' + i, source: i % 5 ? 'weebcentral' : 'gutenberg',
    title: `${MOTS[i % 16]} ${i}${i % 11 ? '' : ' : une histoire au titre bien plus long que les autres'}`,
    status: ['reading', 'planned', 'paused', 'completed'][i % 4], cover: `https://couvertures.invalid/${i % 40}.jpg`,
    addedAt: new Date(1.79e12 - i * 6e5).toISOString(), lastChapter: 10 + (i % 90) }));

async function ouvrir(page, vue = 'grid') {
    await figer(page, 'light');
    await page.addInitScript((v) => localStorage.setItem('mh_prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('mh_prefs') || '{}'), libView: v })), vue);
    await page.route(/\/api\/me\/favorites(\?|$)/, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: FAVS }) : r.fulfill({ json: {} })));
    await page.goto('/bibliotheque.html');
    await expect(page.locator('#libGrid.gf .lib2-card').first()).toBeVisible();
}
const aller = (page, y) => page.evaluate((v) => new Promise((r) => { window.scrollTo({ top: v, behavior: 'instant' }); requestAnimationFrame(() => requestAnimationFrame(r)); }), y);
const cartes = (page) => page.locator('#libGrid .lib2-card').count();
/** Défile par pas et rend le plus grand écart entre le défilement demandé et ce que l'œil voit. */
const secousse = (page, pas, fois) => page.evaluate(async ([p, n]) => {
    const image = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    let pire = 0;
    for (let i = 0; i < n; i++) {
        const c = [...document.querySelectorAll('#libGrid .lib2-card')].find((x) => x.getBoundingClientRect().top > 100);
        const avant = c.getBoundingClientRect().top, id = c.dataset.mangaId;
        window.scrollBy({ top: p, behavior: 'instant' });
        await image();
        const apres = document.querySelector(`#libGrid [data-manga-id="${id}"]`)?.getBoundingClientRect().top;
        if (apres !== undefined) pire = Math.max(pire, Math.abs(avant - p - apres));
    }
    return pire;
}, [pas, fois]);

for (const [nom, width, height] of [['bureau', 1280, 800], ['téléphone', 390, 844]]) for (const vue of ['grid', 'list', 'table', 'dos'])
    test(`10 000 séries, ${vue}, ${nom} : peu d'éléments, vraie longueur, rien ne saute`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await ouvrir(page, vue);
        const max = vue === 'dos' ? 300 : 80;
        expect(await cartes(page)).toBeLessThan(max);
        expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(100000);
        expect(await secousse(page, 300, 12)).toBeLessThan(1);
        await aller(page, 1e9); await aller(page, 1e9);
        await expect(page.locator('[data-manga-id="s-9999"]')).toBeInViewport();
        expect(await secousse(page, -300, 12)).toBeLessThan(1);
        expect(await cartes(page)).toBeLessThan(max);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });

test('sections, index A→Z et changement de largeur', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await ouvrir(page);
    await page.locator('#libGroup').selectOption('statut', { force: true });
    await expect(page.locator('#libGrid .lib-groupe').first()).toBeVisible();
    expect(await secousse(page, 400, 8)).toBeLessThan(1);
    await aller(page, 1e9); await aller(page, 1e9);
    await expect(page.locator('#libGrid .lib2-card').last()).toBeInViewport();

    await page.locator('#libGroup').selectOption('', { force: true });
    await page.locator('#libSort').selectOption('title', { force: true });
    await page.locator('#libIndex [data-lettre="Z"]').click();
    const z = page.locator('#libGrid .lib2-card:focus');
    await expect(z).toBeInViewport();
    await expect(z).toContainText('Zone');
    const id = await z.getAttribute('data-manga-id');
    await page.setViewportSize({ width: 900, height: 800 });
    await expect(page.locator(`[data-manga-id="${id}"]`)).toBeInViewport();
    expect(await cartes(page)).toBeLessThan(80);
});

test('une série choisie le reste hors de l’écran, Maj + clic prend tout ce qui sépare', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await ouvrir(page, 'table');
    const rangee = (i) => page.locator(`[data-manga-id="s-${i}"]`);
    await rangee(3).click({ modifiers: ['Control'] });
    await expect(rangee(3)).toHaveClass(/selected/);
    await aller(page, 40000);
    await expect(rangee(3)).toHaveCount(0);
    const loin = await page.evaluate(() => { const c = [...document.querySelectorAll('#libGrid .lib2-card')].find((x) => x.getBoundingClientRect().top > 200); return +c.dataset.mangaId.slice(2); });
    expect(loin).toBeGreaterThan(300);
    await rangee(loin).click({ modifiers: ['Shift'] });
    await expect(page.locator('#bulkCount')).toContainText(new RegExp(String(loin - 2).replace(/\B(?=(\d{3})+$)/g, '.?')));
    await page.keyboard.press('Home');
    await expect(rangee(4)).toHaveClass(/selected/);
    await expect(rangee(2)).not.toHaveClass(/selected/);
});

test('le clavier ne perd pas sa place', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await ouvrir(page);
    await page.locator('[data-manga-id="s-7"]').focus();
    await aller(page, 3000);
    await expect(page.locator('[data-manga-id="s-7"]')).toBeFocused();
    await aller(page, 200000);
    await expect(page.locator('[data-manga-id="s-7"]')).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-manga-id="s-7"]')).toBeFocused();
    await expect(page.locator('[data-manga-id="s-7"]')).toBeInViewport();
});

test('revenir d’une série ramène où on était', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await ouvrir(page);
    await aller(page, 90000);
    const carte = page.locator('#libGrid .lib2-card').nth(20), id = await carte.getAttribute('data-manga-id');
    await carte.scrollIntoViewIfNeeded();
    await page.evaluate(() => { location.href = '/aide.html'; });
    await page.waitForURL(/aide/);
    await page.goBack();
    await expect(page.locator(`[data-manga-id="${id}"]`)).toBeInViewport();
});
