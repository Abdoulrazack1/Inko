// UXD-38 : les statistiques montrent les chiffres d'abord ; un objectif se lit, et s'ouvre pour se régler.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { pireContraste } = require('../helpers/fond-reel');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

// Les autres essais lisent des chapitres avec le même compte : sans ce rideau,
// leur temps de lecture ajoutait des chiffres et des sections à cette page.
test.beforeEach(async ({ page }) => {
    await page.route(/\/api\/me\/temps-lecture/, (r) => r.fulfill({ json: { mesure: false, parJour: [], parSerie: [], parHeure: [] } }));
    await page.route(/\/api\/me\/stats\/temps-series/, (r) => r.fulfill({ json: { total: 0, series: [] } }));
});

test('au téléphone : les chiffres, puis des mois lisibles jusqu’à aujourd’hui', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await figer(page, 'light');
    await page.goto('/stats.html', { waitUntil: 'load' });
    await expect(page.locator('.st-card')).toHaveCount(5);
    const bas = await page.locator('.st-card').last().evaluate((e) => e.getBoundingClientRect().bottom);
    expect(bas).toBeLessThan(400);
    // Rien à faire défiler, et des cases qu'on distingue (UXD-55).
    expect(await page.locator('.hm').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    expect((await page.locator('.hm i').last().boundingBox())?.width).toBeGreaterThan(8);
    const ordre = await page.locator('#stBody [data-bloc]').evaluateAll((es) => es.map((e) => e.dataset.bloc));
    expect(ordre.slice(0, 4)).toEqual(['totaux', 'calendrier', 'genres', 'objectifs']);
});

test('régler l’objectif : le champ s’ouvre, Entrée enregistre et l’avancée suit', async ({ page }) => {
    await figer(page, 'dark');
    await page.goto('/stats.html', { waitUntil: 'load' });
    await expect(page.locator('#goalInput')).toBeHidden();
    await page.getByRole('button', { name: 'Modifier : Objectif de la semaine' }).click();
    await expect(page.locator('#goalInput')).toBeFocused();
    await page.locator('#goalInput').fill('5');
    await page.keyboard.press('Enter');
    await expect(page.locator('#goalLabel')).toContainText('/ 5 chapitre');
    await expect(page.locator('#goalInput')).toBeHidden();
    await page.getByRole('button', { name: /^Fixer : Défi de lecture/ }).click();
    await page.locator('#yearInput').fill('100');
    await page.locator('#yearForm button').click();
    await expect(page.locator('#yearLabel')).toContainText('/ 100 chapitre');
});

// UXD-55
test('sur grand écran : deux colonnes, et la page reste courte', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await figer(page, 'dark');
    await page.goto('/stats.html', { waitUntil: 'load' });
    const boite = async (bloc) => page.locator(`[data-bloc="${bloc}"]`).evaluate((e) => ({ y: Math.round(e.getBoundingClientRect().top), x: Math.round(e.getBoundingClientRect().left) }));
    await expect(page.locator('#stVitesse')).toBeVisible();
    const [a, b] = [await boite('objectifs'), await boite('periodes')];
    expect(a.y).toBe(b.y);
    expect(b.x).toBeGreaterThan(a.x);
    expect(await page.locator('.st-act li').count()).toBeLessThanOrEqual(8);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(2600);
});

test('les succès : les mêmes sur les statistiques et sur le profil', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/stats.html', { waitUntil: 'load' });
    await expect(page.locator('.st-succes li')).toHaveCount(3);
    const ici = (await page.locator('[data-bloc="succes"] .st-compte').textContent()) || '';
    await page.getByRole('link', { name: 'Tous les succès' }).click();
    await expect(page.locator('.succes')).toHaveCount(15);
    await expect(page.locator('#badgesCompte')).toHaveText(`${ici} débloqués`);
});

// UXD-60
for (const [nom, l, h, theme] of [['bureau', 1440, 900, 'dark'], ['téléphone', 390, 844, 'light']]) test(`chaque sujet a sa carte, sans cadre ni filet, ${nom}`, async ({ page }) => {
    await page.setViewportSize({ width: l, height: h });
    await figer(page, theme);
    const jours = Object.fromEntries([...Array(200)].map((_, i) => [new Date(Date.UTC(2026, 0, 3 + i)).toISOString().slice(0, 10), (i % 4) + 1]));
    await page.route(/\/api\/me\/stats(\?|$)/, (r) => r.fulfill({ json: { totals: { favorites: 38, library: 41, chapters_read: 1284, chapters_this_month: 47, series_read: 63, ratings: 4 }, heatmap: jours, streak: { current: 6, longest: 23 } } }));
    await page.goto('/stats.html', { waitUntil: 'load' });
    await expect(page.locator('.st-card .v').first()).toHaveText(/^1\s284$/);
    const hauts = await page.locator('.st-card').evaluateAll((es) => new Set(es.map((e) => Math.round(e.getBoundingClientRect().top))).size);
    // UXD-88 : le total en grand, les quatre autres sur une ligne ; le record sous la série en cours.
    expect(hauts).toBe(2);
    await expect(page.locator('.st-card.accent')).toHaveText(/6\s*Jours d’affilée\s*Record\s:\s*23/);
    for (const s of await page.locator('.st-panel').evaluateAll((es) => es.filter((e) => /** @type {HTMLElement} */ (e).offsetParent).map((e) => { const c = getComputedStyle(e); return [c.backgroundColor, c.borderLeftWidth, c.borderTopWidth].join(); }))) expect(s).toMatch(/^rgb\(.*\),0px,0px$/);
    await expect(page.locator('#retroPanel dd').nth(2)).toHaveText('4 chapitres 6 janvier 2026');
    await expect(page.locator('#retroPanel dt')).toHaveText(['Chapitres lus', 'Jours de lecture', 'Meilleure journée', 'Mois le plus dense', 'Plus longue série']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

// UXD-88
const BLANCHE = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#fff"/></svg>';
test('l’affiche se lit sur une couverture toute blanche, et la semaine finit aujourd’hui', async ({ page }) => {
    await figer(page, 'light');
    await page.route(/\/api\/img\?|\.invalid\//, (r) => r.fulfill({ contentType: 'image/svg+xml', body: BLANCHE }));
    for (const [width, height] of /** @type {[number, number][]} */ ([[1280, 900], [768, 1024], [390, 844]])) {
        await page.setViewportSize({ width, height });
        await page.goto('/stats.html', { waitUntil: 'load' });
        await expect(page.locator('.st-une .decor img')).toHaveCount(1);
        await page.waitForTimeout(300);
        for (const sel of ['.st-card:first-child .v', '.st-card.accent .v', '.st-card:last-child .l', '.st-sem h2', '.st-sem .st-compte', '.st-sem-barres span:last-child small', '.st-sem-barres span:last-child b'])
            expect(await pireContraste(page, sel), `${sel} en ${width} px`).toBeGreaterThanOrEqual(4.5);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} px`).toBe(true);
    }
    // Le 1er décembre 2026 est un mardi : trois chapitres, la barre la plus haute.
    await expect(page.locator('.st-sem-barres')).toHaveAttribute('aria-label', /^mercredi : 0, .*, lundi : 2, mardi : 3$/);
    const h = await page.locator('.st-sem-barres i').evaluateAll((es) => es.map((e) => e.getBoundingClientRect().height));
    expect(Math.max(...h)).toBe(h[6]);
});

test('le podium de l’année : trois séries, la première au milieu, et le texte copié les nomme', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await figer(page, 'dark');
    await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (/** @type {string} */ t) => { /** @type {any} */ (window).copie = t; } } }); });
    const jours = Object.fromEntries([...Array(20)].map((_, i) => [new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10), 2]));
    await page.route(/\/api\/me\/stats(\?|$)/, (r) => r.fulfill({ json: { totals: { chapters_read: 40 }, heatmap: jours, streak: { current: 0, longest: 20 } } }));
    const lus = (/** @type {number} */ n, /** @type {number} */ an) => Array.from({ length: n }, (_, i) => ({ chapterId: 'x' + i, chapter: String(i), readAt: `${an}-10-02T10:00:00Z` }));
    await page.route(/\/api\/me\/read-chapters/, (r) => r.fulfill({ json: { 'ref-0': lus(4, 2026), 'ref-1': lus(9, 2026), 'ref-2': lus(6, 2026), 'ref-3': lus(90, 2025), 'ref-4': lus(1, 2026) } }));
    await page.goto('/stats.html', { waitUntil: 'load' });
    const marches = page.locator('.sr-top li');
    await expect(marches).toHaveText([/1\s*Kaze no Uta\s*9 chapitres/, /2\s*Les Encres du Nord\s*6 chapitres/, /3\s*Le Passeur de lune\s*4 chapitres/]);
    const x = await marches.evaluateAll((es) => es.map((e) => e.getBoundingClientRect().left));
    expect(x[1]).toBeLessThan(x[0]);
    expect(x[0]).toBeLessThan(x[2]);
    await expect(marches.first().getByRole('link')).toHaveAttribute('href', 'serie.html?id=ref-1&source=weebcentral');
    await page.getByRole('button', { name: 'Copier ma rétrospective' }).click();
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).copie)).toContain('Top séries : Kaze no Uta (9), Les Encres du Nord (6), Le Passeur de lune (4)');
});

// UXD-114
test('ce que tu lis : les genres en tuiles, comptés en chapitres, et le jour où tu lis', async ({ page }) => {
    await figer(page, 'light');
    await page.addInitScript(() => localStorage.setItem('inko_tags_series', JSON.stringify({ 'weebcentral|ref-0': ['Action', 'Sci-fi'], 'weebcentral|ref-1': ['Science-fiction', 'Drame'], 'weebcentral|ref-2': ['Romance'] })));
    const lus = Object.fromEntries([30, 20, 10].map((n, i) => ['ref-' + i, Array.from({ length: n }, (_, k) => ({ chapterId: `c${k}`, chapter: String(k), readAt: '2026-05-04T10:00:00Z' }))]));
    await page.route(/\/api\/me\/read-chapters/, (r) => r.fulfill({ json: lus }));
    // Vingt lundis de lecture : le jour ressort.
    const jours = Object.fromEntries([...Array(20)].map((_, i) => [new Date(Date.UTC(2026, 10, 30 - 7 * i)).toISOString().slice(0, 10), 3]));
    await page.route(/\/api\/me\/stats(\?|$)/, (r) => r.fulfill({ json: { totals: { chapters_read: 60 }, heatmap: jours, streak: { current: 0, longest: 1 } } }));
    await page.goto('/stats.html', { waitUntil: 'load' });
    const tuiles = page.locator('.st-genres a');
    await expect(tuiles).toHaveCount(4);
    await expect(tuiles.first()).toHaveText(/83 %\s*Science-fiction\s*50 chapitres/);
    await expect(tuiles.first()).toHaveAttribute('href', 'genre.html?nom=Sci-fi');
    await expect(tuiles.first().locator('.st-vig')).toHaveCount(2);
    await expect(page.locator('#stPhrase')).toHaveText('Tu lis surtout le lundi, 3 chapitres par jour de lecture.');
    await expect(page.locator('.hm-fort')).toHaveText(/lun\s*60/);
    // Les rangées de totaux suivent celles de la carte.
    const bas = (sel) => page.locator(sel).evaluate((e) => Math.round(e.getBoundingClientRect().bottom));
    expect(Math.abs(await bas('.hm') - await bas('.hm-jours'))).toBeLessThanOrEqual(1);
    // Le bloc se masque comme les autres.
    await page.getByRole('button', { name: 'Choisir les blocs' }).click();
    await page.getByRole('checkbox', { name: 'Ce que tu lis' }).uncheck();
    await expect(page.locator('.st-genres')).toBeHidden();
    await page.getByRole('checkbox', { name: 'Ce que tu lis' }).check();
});
