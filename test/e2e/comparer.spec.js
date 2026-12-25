// UXD-90 : le même chapitre chez deux sources. Côte à côte sur un ordinateur,
// l'une après l'autre au téléphone, au même endroit du chapitre.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

async function deuxSources(page, adresse = '?manga=a1&chapter=c1&source=a') {
    await figer(page, 'light');
    const src = (id, name) => ({ id, name, type: 'manga', lang: 'fr', capabilities: ['search'], version: '1.0.0', baseUrl: 'https://x.invalid' });
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [src('a', 'Lune Rouge'), src('b', 'Encre Bleue')] }));
    await page.route(/\/api\/sources\/(a|b)\//, (r) => {
        const u = r.request().url(), b = /sources\/b/.test(u);
        if (/search/.test(u)) return r.fulfill({ json: { results: [{ id: 'b1', title: 'Le Passeur de lune' }] } });
        if (/pages/.test(u)) return r.fulfill({ json: { pages: Array.from({ length: b ? 7 : 5 }, (_, i) => ({ url: `https://planches.invalid/${i + 1}.jpg` })) } });
        if (/chapters/.test(u)) return r.fulfill({ json: { results: [{ id: b ? 'cb' : 'c1', chapter: '12', title: 'La marée' }] } });
        return r.fulfill({ json: { id: 'a1', title: 'Le Passeur de lune' } });
    });
    await page.goto(`/comparer.html${adresse}`);
}
const part = (page, id) => page.locator(`#${id}`).evaluate((e) => e.scrollTop / (e.scrollHeight - e.clientHeight));

test('sur un ordinateur : deux colonnes, celle qui a des pages en plus le dit', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await deuxSources(page);
    await expect(page.locator('#cmpB .cmp-tete')).toHaveText(/E\s*Encre Bleue\s*7 pages, 2 de plus\s*(700 px)?\s*1 \/ 7/);
    await expect(page.locator('#cmpA .cmp-tete')).toHaveText(/L\s*Lune Rouge\s*5 pages\s*(700 px)?\s*1 \/ 5/);
    await expect(page.locator('#cmpSous')).toHaveText('Chapitre 12 · La marée');
    await expect(page.locator('#cmpVoir')).toBeHidden();
    // Tout tient dans l'écran : ce sont les colonnes qui défilent.
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1);
    await expect.poll(() => page.locator('.cmp-page').evaluateAll((es) => es.slice(0, 3).every((e) => /** @type {HTMLImageElement} */ (e).naturalWidth > 0))).toBe(true);
    await page.locator('#cmpA').evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await expect(page.locator('#cmpA .cmp-ou')).toHaveText('5 / 5');
    await expect.poll(() => part(page, 'cmpB')).toBeGreaterThan(0.9);
});

test('au téléphone : une à la fois, et l’on reste au même endroit', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await deuxSources(page);
    const voir = page.getByRole('group', { name: 'Traduction affichée' });
    await expect(voir.getByRole('button')).toHaveText([/Lune Rouge\s*5 pages/, /Encre Bleue\s*7 pages/]);
    await expect(page.locator('#cmpB')).toBeHidden();
    expect((await page.locator('#cmpA').boundingBox())?.width).toBe(390);
    await expect.poll(() => page.locator('#cmpA .cmp-page').first().evaluate((e) => /** @type {HTMLImageElement} */ (e).naturalWidth)).toBeGreaterThan(0);
    await page.locator('#cmpA').evaluate((e) => { e.scrollTop = (e.scrollHeight - e.clientHeight) / 2; });
    await expect.poll(() => part(page, 'cmpB')).toBeGreaterThan(0.35);
    await voir.getByRole('button', { name: /Encre Bleue/ }).click();
    await expect(voir.getByRole('button', { name: /Encre Bleue/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#cmpB')).toBeVisible();
    await expect(page.locator('#cmpA')).toBeHidden();
    expect(await part(page, 'cmpB')).toBeGreaterThan(0.35);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true);
});

test('sans chapitre : la page dit où aller, sans réglages inutiles', async ({ page }) => {
    await deuxSources(page, '');
    await expect(page.getByRole('heading', { name: 'Choisis d’abord un chapitre' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ouvrir ma bibliothèque' })).toHaveAttribute('href', 'bibliotheque.html');
    await expect(page.locator('.cmp-reglages')).toBeHidden();
    await expect(page.locator('#cmpB')).toBeHidden();
});

// LEC-21 : trois sources, trois largeurs d'image. La plus nette passe à droite.
async function troisSources(page, largeurs) {
    await figer(page, 'light');
    const src = (id, name) => ({ id, name, type: 'manga', lang: 'fr', capabilities: ['search'], version: '1.0.0', baseUrl: 'https://x.invalid' });
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [src('a', 'Lune Rouge'), src('b', 'Encre Bleue'), src('c', 'Papier Fin')] }));
    await page.route(/\/api\/sources\/(a|b|c)\//, (r) => {
        const u = r.request().url(), s = /sources\/(\w)\//.exec(u)[1];
        if (/search/.test(u)) return r.fulfill({ json: { results: [{ id: s + '1', title: 'Le Passeur de lune' }] } });
        if (/pages/.test(u)) return r.fulfill({ json: { pages: Array.from({ length: 6 }, (_, i) => ({ url: `https://planches.invalid/${s}/${i + 1}.jpg` })) } });
        if (/chapters/.test(u)) return r.fulfill({ json: { results: [{ id: 'c' + s, chapter: '12', title: 'La marée' }] } });
        return r.fulfill({ json: { id: 'a1', title: 'Le Passeur de lune' } });
    });
    await page.route(/planches\.invalid/, (r) => {
        const [, s, n] = /planches\.invalid(?:\/|%2F)(\w)(?:\/|%2F)(\d+)/i.exec(r.request().url());
        // La quatrième est une double page : deux fois plus large, elle ne doit pas compter.
        const l = largeurs[s] * (n === '4' ? 2 : 1);
        return r.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${l}" height="${largeurs[s] * 1.4}"><rect width="100%" height="100%" fill="#ddd"/></svg>` });
    });
}

test('« Trouver la plus nette » mesure chaque source et passe la meilleure à droite', async ({ page }) => {
    await page.setViewportSize({ width: 1360, height: 800 });
    await troisSources(page, { a: 800, b: 700, c: 1600 });
    await page.goto('/comparer.html?manga=a1&chapter=ca&source=a');
    await expect(page.locator('#cmpA .cmp-def')).toHaveText('800 px');
    await expect(page.locator('#cmpB .cmp-tete strong')).toHaveText('Encre Bleue');
    await page.getByRole('button', { name: 'Trouver la plus nette' }).click();
    await expect(page.locator('#cmpB .cmp-tete strong')).toHaveText('Papier Fin');
    await expect(page.locator('#cmpB .cmp-def')).toHaveText(/^1.600 px$/);
    await expect(page.locator('#cmpB .cmp-nette')).toBeVisible();
    await expect(page.locator('#cmpA .cmp-nette')).toBeHidden();
    await expect(page.locator('#cmpSourceB option')).toHaveText([/^Encre Bleue, 700 px$/, /^Papier Fin, 1.600 px$/]);
    await expect(page.getByText(/La plus nette\s:\s*Papier Fin/)).toBeVisible();
});

test('depuis le lecteur, la mesure part toute seule ; à définition égale, on reste où l’on est', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await troisSources(page, { a: 1500, b: 1500, c: 900 });
    await page.goto('/comparer.html?manga=a1&chapter=ca&source=a&nette=1');
    await expect(page.getByText('Ta source est déjà parmi les plus nettes')).toBeVisible();
    await expect(page.locator('.cmp-nette:visible')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
