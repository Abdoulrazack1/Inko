// FIC-03 : préférer une équipe de traduction, et masquer les autres.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const v = (id, n, equipe) => ({ id, chapter: n, title: 'Chapitre ' + n, lang: 'fr', pages: 20, publishedAt: '2026-01-0' + n, scanlator: equipe });
const RESULTS = [
    { ...v('a3', 3, 'Lune Rouge'), versions: [v('b3', 3, 'Encre Bleue')] },
    v('a2', 2, 'Lune Rouge'),
    { ...v('a1', 1, 'Lune Rouge'), versions: [v('b1', 1, 'Encre Bleue')] },
];

test('choisir une équipe, masquer les autres, et retrouver le choix après rechargement', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/sources\/[^/]+\/mangas\/equipes-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'equipes-e2e', title: 'Série à deux équipes', description: '', genres: [], authors: [], cover: '' } }));
    await page.route(/\/mangas\/equipes-e2e\/chapters/, (r) => r.fulfill({ json: { results: RESULTS, total: 3 } }));
    await page.goto('/serie.html?id=equipes-e2e&source=mangadex');
    await page.locator('[data-tab="chapitres"]').click();
    const ids = () => page.locator('.chapter-row').evaluateAll((l) => l.map((a) => a.dataset.chap));

    await expect(page.locator('#chapEquipeChoix option')).toHaveText(['Toutes les équipes', 'Lune Rouge · 3', 'Encre Bleue · 2']);
    await expect(page.locator('#chapEquipeSeule')).toHaveCount(0);   // rien à masquer sans équipe choisie
    expect(await ids()).toEqual(['a3', 'a2', 'a1']);

    await page.locator('#chapEquipeChoix').selectOption('Encre Bleue');
    await expect(page.locator('#chapEquipeChoix')).toBeFocused();
    await expect.poll(ids).toEqual(['b3', 'a2', 'b1']);
    await expect(page.locator('.chapter-row').first().locator('.chapter-equipe')).toHaveText('Encre Bleue');

    await page.locator('#chapEquipeSeule').check();
    await expect.poll(ids).toEqual(['b3', 'b1']);

    await page.reload();
    await page.locator('[data-tab="chapitres"]').click();
    await expect.poll(ids).toEqual(['b3', 'b1']);
    await expect(page.locator('#chapEquipeChoix')).toHaveValue('Encre Bleue');
    await expect(page.locator('#chapEquipeSeule')).toBeChecked();

    await page.locator('#chapEquipeChoix').selectOption('');
    await expect.poll(ids).toEqual(['a3', 'a2', 'a1']);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('inko_equipe:')))).toEqual([]);
});

test('une seule équipe : rien à choisir', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/sources\/[^/]+\/mangas\/equipes-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'equipes-e2e', title: 'Série à une équipe', description: '', genres: [], authors: [], cover: '' } }));
    await page.route(/\/mangas\/equipes-e2e\/chapters/, (r) => r.fulfill({ json: { results: [v('a1', 1, 'Lune Rouge')], total: 1 } }));
    await page.goto('/serie.html?id=equipes-e2e&source=mangadex');
    await page.locator('[data-tab="chapitres"]').click();
    await expect(page.locator('.chapter-row')).toHaveCount(1);
    await expect(page.locator('#chapEquipeChoix')).toHaveCount(0);
});

// FIC-04 : une source qui rend tout à la suite, langues et équipes mêlées.
const TOUT = [
    { ...v('e3', 3, 'Night Owls'), lang: 'en' }, v('f3', 3, 'Lune Rouge'),
    { ...v('e2', 2, 'Night Owls'), lang: 'en' }, v('f2', 2, 'Lune Rouge'), v('g2', 2, 'Encre Bleue'),
    { ...v('e1', 1, 'Night Owls'), lang: 'en' }, v('g1', 1, 'Encre Bleue'),
];
async function melee(page) {
    await passerPremierLancement(page, { consentement: true });
    const envois = [];
    await page.route(/\/sources\/[^/]+\/mangas\/melee-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'melee-e2e', title: 'Série mêlée', description: '', genres: [], authors: [], cover: '' } }));
    await page.route(/\/mangas\/melee-e2e\/chapters/, (r) => r.fulfill({ json: { results: TOUT, total: TOUT.length } }));
    await page.route(/\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: [1, 2].map((n) => ({ url: `https://planches.invalid/${n}.jpg` })) } }));
    await page.route(/planches\.invalid|\/api\/img/, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"/>' }));
    await page.route(/\/me\/read-chapters/, (r) => {
        if (r.request().method() === 'GET') return r.fulfill({ json: { 'melee-e2e': [{ chapterId: 'e1', chapter: 1 }] } });
        envois.push([new URL(r.request().url()).pathname.split('/').pop(), r.request().postDataJSON()]);
        return r.fulfill({ json: { ok: true } });
    });
    return envois;
}

test('une rangée par chapitre, dans sa langue, et les autres versions à un clic', async ({ page }) => {
    const envois = await melee(page);
    await page.goto('/serie.html?id=melee-e2e&source=weebcentral');
    await page.locator('[data-tab="chapitres"]').click();
    const rangees = page.locator('.chapter-row');
    const ids = () => rangees.evaluateAll((l) => l.map((a) => a.dataset.chap));
    await expect.poll(ids).toEqual(['f3', 'f2', 'g1']);
    await expect(page.locator('#chapCount')).toHaveText('3');
    // Le 1 a été lu en anglais : il est lu. Le rendre non lu l'enlève partout.
    await expect(rangees.nth(2)).toHaveClass(/chapter-row--read/);
    await rangees.nth(2).locator('.chapter-read-dot').click();
    await expect.poll(() => envois).toEqual([['unmark-bulk', { mangaId: 'melee-e2e', chapterIds: ['g1', 'e1'] }]]);

    await rangees.nth(1).getByRole('button', { name: '3 versions' }).click();
    const menu = page.getByRole('menu', { name: 'Chapitre 2' });
    await expect(menu.getByRole('menuitem')).toHaveCount(3);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    await menu.getByRole('menuitem', { name: /Night Owls/ }).click();
    await expect(page).toHaveURL(/chapitre\.html\?.*chapter=e2/);
});

test('le lecteur connaît la version ouverte, et reste dans la même langue', async ({ page }) => {
    await melee(page);
    await page.goto('/chapitre.html?manga=melee-e2e&chapter=e2&source=weebcentral&page=1');
    await expect(page).toHaveTitle(/2$/);
    await page.keyboard.press('n');
    await expect(page).toHaveURL(/chapter=e3/);
});
