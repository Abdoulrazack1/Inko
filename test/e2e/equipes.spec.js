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

    await expect(page.locator('#chapEquipeChoix option')).toHaveText(['Toutes (version habituelle)', 'Lune Rouge · 3', 'Encre Bleue · 2']);
    await expect(page.locator('#chapEquipeSeule')).toBeDisabled();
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
    await expect(page.locator('#chapEquipe')).toHaveCount(0);
});
