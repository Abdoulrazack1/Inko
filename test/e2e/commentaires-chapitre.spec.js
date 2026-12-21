// SOC-02 : sur la fiche d'une série, un commentaire rattaché à un chapitre que
// l'on n'a pas encore lu reste replié, comme un spoiler, réponses comprises.
// Les commentaires et la source sont simulés : seul l'affichage est éprouvé.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const ID = 'commentaires-chapitre-e2e';
const CHAPITRES = ['3', '2', '1'].map((n) => ({ id: `cc-c${n}`, chapter: n, title: `Chapitre ${n}`, date: '2026-12-01' }));
const COMMENTAIRES = [
    { id: 1, text: 'Sur le premier chapitre', chapterId: 'cc-c1', user: 'Lina', createdAt: '2026-12-10T10:00:00Z' },
    { id: 2, text: 'Révélation du chapitre 3', chapterId: 'cc-c3', user: 'Sam', createdAt: '2026-12-11T10:00:00Z' },
    { id: 3, text: 'Réponse qui en dit trop', parentId: 2, user: 'Lina', createdAt: '2026-12-12T10:00:00Z' },
    { id: 4, text: 'Sans chapitre', user: 'Sam', createdAt: '2026-12-09T10:00:00Z' },
];

test('un commentaire sur un chapitre pas encore lu reste replié, réponses comprises', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(new RegExp(`/sources/[^/]+/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'Commentaires', genres: [], authors: [], cover: '', status: 'ongoing' } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: CHAPITRES, total: 3 } }));
    await page.route(new RegExp(`/comments/${ID}`), (r) => r.fulfill({ json: { items: COMMENTAIRES, total: 4, hasMore: false } }));
    // Le chapitre 1 est lu : 1 se lit, 3 (et sa réponse) reste replié.
    await page.route(/\/me\/read-chapters/, (r) => r.fulfill({ json: { [ID]: [{ chapterId: 'cc-c1', chapter: '1' }] } }));
    await page.goto(`/serie.html?id=${ID}&source=mangadex`);
    const texte = (id) => page.locator(`#comment-${id} .comment-text`);
    await expect(texte(1)).toBeVisible();
    await expect(texte(1)).not.toHaveClass(/comment-spoiler/);
    await expect(texte(4)).not.toHaveClass(/comment-spoiler/);
    await expect(texte(2)).toHaveClass(/comment-avance/);
    await expect(texte(2).locator('.comment-spoiler-veil')).toContainText('pas encore lu');
    await expect(texte(3)).toHaveClass(/comment-avance/);
    await texte(2).click();
    await expect(texte(2)).toHaveClass(/revealed/);
    await expect(texte(3)).not.toHaveClass(/revealed/);
});
