// DEC-04 : la page d'un genre — populaires, récents, non lus.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const serie = (id) => ({ id, title: 'Titre ' + id, author: 'Autrice', cover: '' });

test('trois vues au clavier, gardées dans l’adresse, et la fiche série y mène', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const demandes = [];
    await page.route(/\/api\/(sources\/[^/]+\/)?mangas\/search/, (r) => {
        const u = new URL(r.request().url());
        demandes.push(u.searchParams.get('sort') + ':' + u.searchParams.getAll('includedTags').join());
        const ids = u.searchParams.get('sort') === 'latest' ? ['r1', 'p2', 'r2'] : ['p1', 'p2', 'p3'];
        return r.fulfill({ json: { results: ids.map(serie), total: 3 } });
    });
    await page.route(/\/api\/me\/progress(\?|$)/, (r) => r.fulfill({ json: { p1: { chapterId: 'c1' }, r2: { chapterId: 'c9' } } }));
    await page.goto('/genre.html?nom=Romance');
    await expect(page.locator('h1')).toHaveText('Romance');
    await expect(page.getByRole('tab', { name: 'Populaires' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.ge-carte .se-title')).toHaveText(['Titre p1', 'Titre p2', 'Titre p3']);
    expect(demandes).toEqual(['popularity:Romance']);

    await page.getByRole('tab', { name: 'Populaires' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Récents' })).toBeFocused();
    await expect(page.locator('.ge-carte .se-title')).toHaveText(['Titre r1', 'Titre p2', 'Titre r2']);
    expect(new URL(page.url()).searchParams.get('vue')).toBe('recents');

    await page.keyboard.press('ArrowRight');
    // p1 et r2 sont commencées ; p2 n'apparaît qu'une fois.
    await expect(page.locator('.ge-carte .se-title')).toHaveText(['Titre p2', 'Titre p3', 'Titre r1']);
    expect(demandes).toEqual(['popularity:Romance', 'latest:Romance']);
    await expect(page.getByRole('link', { name: 'Affiner dans le catalogue' })).toHaveAttribute('href', 'catalogue.html?tags=Romance');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await page.reload();
    await expect(page.getByRole('tab', { name: 'Non lus' })).toHaveAttribute('aria-selected', 'true');

    await page.route(/\/sources\/[^/]+\/mangas\/ge-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'ge-e2e', title: 'Série', description: '', tags: ['Romance'], genres: ['Romance'], authors: [], cover: '' } }));
    await page.route(/\/mangas\/ge-e2e\/chapters/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
    await page.goto('/serie.html?id=ge-e2e&source=mangadex');
    const liens = page.locator('a.tag-link', { hasText: 'Romance' });
    await expect(liens.first()).toBeVisible();
    expect(new Set(await liens.evaluateAll((l) => l.map((a) => a.getAttribute('href'))))).toEqual(new Set(['genre.html?nom=Romance']));
});
