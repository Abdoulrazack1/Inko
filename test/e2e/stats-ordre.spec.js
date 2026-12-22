// UXD-38 : les statistiques montrent les chiffres d'abord ; un objectif se lit, et s'ouvre pour se régler.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

test('au téléphone : les six chiffres, puis des mois lisibles jusqu’à aujourd’hui', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await figer(page, 'light');
    await page.goto('/stats.html', { waitUntil: 'load' });
    await expect(page.locator('.st-card')).toHaveCount(6);
    const bas = await page.locator('.st-card').last().evaluate((e) => e.getBoundingClientRect().bottom);
    expect(bas).toBeLessThan(400);
    // Rien à faire défiler, et des cases qu'on distingue (UXD-55).
    expect(await page.locator('.hm').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    expect((await page.locator('.hm i').last().boundingBox())?.width).toBeGreaterThan(8);
    const ordre = await page.locator('#stBody [data-bloc]').evaluateAll((es) => es.map((e) => e.dataset.bloc));
    expect(ordre.slice(0, 3)).toEqual(['totaux', 'calendrier', 'objectifs']);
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
for (const [nom, l, h, theme] of [['bureau', 1440, 900, 'dark'], ['téléphone', 390, 844, 'light']]) test(`plus de boîtes : des chiffres nets, des sections séparées par un filet, ${nom}`, async ({ page }) => {
    await page.setViewportSize({ width: l, height: h });
    await figer(page, theme);
    const jours = Object.fromEntries([...Array(200)].map((_, i) => [new Date(Date.UTC(2026, 0, 3 + i)).toISOString().slice(0, 10), (i % 4) + 1]));
    await page.route(/\/api\/me\/stats(\?|$)/, (r) => r.fulfill({ json: { totals: { favorites: 38, library: 41, chapters_read: 1284, chapters_this_month: 47, series_read: 63, ratings: 4 }, heatmap: jours, streak: { current: 6, longest: 23 } } }));
    await page.goto('/stats.html', { waitUntil: 'load' });
    await expect(page.locator('.st-card .v').first()).toHaveText(/^1\s284$/);
    const hauts = await page.locator('.st-card').evaluateAll((es) => new Set(es.map((e) => Math.round(e.getBoundingClientRect().top))).size);
    expect(hauts).toBe(l > 1000 ? 1 : 2);
    for (const s of await page.locator('.st-panel').evaluateAll((es) => es.filter((e) => /** @type {HTMLElement} */ (e).offsetParent).map((e) => { const c = getComputedStyle(e); return [c.backgroundColor, c.borderLeftWidth, c.borderTopWidth].join(); }))) expect(s).toBe('rgba(0, 0, 0, 0),0px,1px');
    await expect(page.locator('#retroPanel dt')).toHaveText(['Chapitres lus', 'Jours de lecture', 'Meilleure journée', 'Mois le plus dense', 'Plus longue série']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
