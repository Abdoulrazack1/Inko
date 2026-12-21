// FIC-15 : l'onglet « Carnet » de la fiche série réunit les notes et les
// signets, chapitre par chapitre. Notes et signets sont simulés : rien
// n'est écrit dans la base de test.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('les notes et les signets de la série se lisent dans un onglet, dans l’ordre des chapitres', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const notes = [
        { id: 901, mangaId: 'car-e2e', source: 'mangadex', chapterId: 'c12', chapterNum: 12, page: 7, body: 'La réplique du capitaine <b>', createdAt: '2026-12-01T10:00:00Z', pinned: false },
        { id: 902, mangaId: 'car-e2e', source: 'mangadex', chapterId: null, chapterNum: null, page: null, body: 'À relire en entier cet hiver', createdAt: '2026-12-02T10:00:00Z', pinned: false },
        { id: 903, mangaId: 'car-e2e', source: 'mangadex', chapterId: 'c3', chapterNum: 3, page: null, body: 'Premier indice', createdAt: '2026-12-03T10:00:00Z', pinned: true },
    ];
    const demandes = [];
    await page.route(/\/sources\/[^/]+\/mangas\/car-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'car-e2e', title: 'Série annotée', description: '', genres: [], authors: [], cover: '' } }));
    await page.route(/\/mangas\/car-e2e\/chapters/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
    await page.route(/\/me\/notes\?/, (r) => { demandes.push(r.request().url()); r.fulfill({ json: { notes, total: notes.length } }); });
    await page.route(/\/me\/bookmarks(\?|$)/, (r) => r.fulfill({ json: [
        { mangaId: 'car-e2e', source: 'mangadex', chapterId: 'c8', chapterNum: '8', label: 'Le duel', at: Date.parse('2026-12-04T10:00:00Z') },
        { mangaId: 'autre', source: 'mangadex', chapterId: 'x1', chapterNum: '1', label: 'Pas cette série', at: 1 },
    ] }));
    await page.goto('/serie.html?id=car-e2e&source=mangadex');

    const onglet = page.locator('.serie-tab[data-tab="carnet"]');
    await onglet.click();
    await expect(onglet).toHaveText('Carnet (4)');
    expect(demandes.some((u) => /manga=car-e2e/.test(u))).toBe(true);
    const entrees = page.locator('.carnet-entree');
    await expect(entrees).toHaveCount(4);
    // Épinglée, puis la note sur la série, puis les chapitres dans l'ordre.
    await expect(entrees.nth(0)).toContainText('Premier indice');
    await expect(entrees.nth(1)).toContainText('Sur la série');
    await expect(entrees.nth(2)).toContainText('Signet');
    await expect(entrees.nth(2)).toContainText('Chapitre 8');
    await expect(entrees.nth(3)).toContainText('Chapitre 12, page 7');
    // Le texte de la note est échappé, et le lien rouvre la page notée.
    await expect(entrees.nth(3).locator('.carnet-texte')).toHaveText('La réplique du capitaine <b>');
    await expect(entrees.nth(3).locator('a.carnet-lien')).toHaveAttribute('href', /chapter=c12.*&page=7$/);
    await expect(page.locator('.carnet-entree', { hasText: 'Pas cette série' })).toHaveCount(0);
});
