// UXD-82 : une ligne sous chaque couverture, et les lectures en cours en cartes, comme sur l'accueil.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const SERIES = [
    { mangaId: 'c0', title: 'Le Passeur de lune', status: 'planned', unreadCount: 9 },
    { mangaId: 'c1', title: 'Kaze no Uta', status: 'reading', unreadCount: 3 },
    { mangaId: 'c2', title: 'Les Encres du Nord', status: 'paused', unreadCount: 126 },
    { mangaId: 'c3', title: 'Atelier Yoru', status: 'completed', unreadCount: 0 },
].map((f, i) => ({ ...f, id: f.mangaId, cover: `https://couvertures.invalid/${i}.jpg`, source: 'weebcentral', addedAt: `2026-11-0${9 - i}T10:00:00Z` }));

async function ouvrir(page, largeur, hauteur) {
    await page.setViewportSize({ width: largeur, height: hauteur });
    await figer(page, 'light');
    // La vérification silencieuse redessine la grille quand elle répond : ce n'est pas ce qu'on regarde ici.
    await page.addInitScript(() => localStorage.setItem('inko_lib_lastcheck', String(Date.now())));
    await page.route(/\/api\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: SERIES }));
    await page.route(/\/api\/me\/progress(\?|$)/, (r) => r.fulfill({ json: Object.fromEntries(['c1', 'c2', 'c3'].map((id, i) => [id, { chapterId: 'x' + i, chapter: String(1042 + i), page: 5, totalPages: 20, source: 'weebcentral', updatedAt: `2026-11-2${i}T10:00:00Z` }])) }));
    await page.goto('/bibliotheque.html');
    await expect(page.locator('#libGrid .lib2-card')).toHaveCount(4);
}
const carte = (page, titre) => page.locator('#libGrid .lib2-card', { hasText: titre }).locator('.lib2-sub');
/** Ce qui se voit, sans ce qui n'est que lu. Une carte hors écran n'est pas mise en page (PER-04) : on l'amène. */
const visible = async (l) => {
    await l.scrollIntoViewIfNeeded();
    await expect.poll(() => l.evaluate((e) => e.getBoundingClientRect().width)).toBeGreaterThan(0);
    return l.evaluate((e) => [...e.children].filter((x) => x.getBoundingClientRect().width > 2).map((x) => x.textContent.trim()));
};

for (const [largeur, hauteur] of [[1280, 800], [390, 844]]) test(`une ligne par carte, rien en double (${largeur} px)`, async ({ page }) => {
    await ouvrir(page, largeur, hauteur);
    expect(await visible(carte(page, 'Le Passeur de lune'))).toEqual(['9 à lire', 'Pas commencé']);
    expect(await visible(carte(page, 'Kaze no Uta'))).toEqual(['3 à lire', 'Chap. 1042']);
    expect(await visible(carte(page, 'Les Encres du Nord'))).toEqual(['126 à lire', 'En pause', 'Chap. 1043']);
    expect((await visible(carte(page, 'Atelier Yoru')))[0]).toBe('Terminé');
    // Le statut tu reste dit aux lecteurs d'écran.
    await expect(carte(page, 'Kaze no Uta')).toContainText('En cours');
    // La carte la plus bavarde tient aussi sur une ligne.
    expect((await carte(page, 'Les Encres du Nord').boundingBox()).height).toBeLessThan(24);
});

test('la vue Liste a la place : elle montre toujours le statut', async ({ page }) => {
    await ouvrir(page, 1280, 800);
    await page.locator('#libGrid').evaluate((g) => { g.classList.remove('lib2-grid'); g.classList.add('lib2-list'); });
    expect(await visible(carte(page, 'Kaze no Uta'))).toEqual(['3 à lire', 'En cours', 'Chap. 1042']);
});

test('« Reprendre où j’en étais » : des cartes basses, qui ouvrent la lecture', async ({ page }) => {
    await ouvrir(page, 390, 844);
    const cartes = page.locator('#libResume .rep-ligne');
    await expect(cartes).toHaveCount(3);
    expect((await cartes.first().boundingBox()).height).toBeLessThan(100);
    await expect(cartes.first().locator('a')).toHaveAttribute('href', /chapitre\.html.*c3/);
    // Le premier rang de couvertures se voit sans défiler, et la page ne s'élargit pas.
    expect((await page.locator('#libGrid .lib2-cover').first().boundingBox()).y).toBeLessThan(420);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
