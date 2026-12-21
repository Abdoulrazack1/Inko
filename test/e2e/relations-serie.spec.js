// FIC-13 : « Autour de l'œuvre » sur la fiche. AniList et les sources sont simulés.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const noeud = (relationType, id, romaji, plus = {}) => ({ relationType, node: { id, type: 'MANGA', format: 'MANGA', isAdult: false, siteUrl: `https://anilist.co/manga/${id}`,
    title: { romaji, english: null }, startDate: { year: 2010 }, coverImage: { large: null }, ...plus } });
const LIENS = [
    noeud('ADAPTATION', 5, 'Alpha TV', { type: 'ANIME', format: 'TV', siteUrl: 'https://anilist.co/anime/5' }),
    noeud('PREQUEL', 2, 'Alpha Zéro'), noeud('SEQUEL', 3, 'Alpha Suite <b>'),
    noeud('SPIN_OFF', 4, 'Alpha interdit', { isAdult: true }), noeud('CHARACTER', 6, 'Caméo'),
];

async function ouvrir(page, titreAniList) {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/sources\/[^/]+\/mangas\/rel-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'rel-e2e', title: 'Alpha', description: '', genres: [], authors: [], cover: '' } }));
    await page.route(/\/mangas\/rel-e2e\/chapters/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
    await page.route(/\/anilist\/similar/, (r) => r.fulfill({ json: { items: [] } }));
    await page.route(/\/me\/anilist-links$/, (r) => r.fulfill({ json: r.request().method() === 'GET' ? {} : { ok: true } }));
    await page.route(/\/anilist\/public\/recherche/, (r) => r.fulfill({ json: { data: { Page: { media: [{ id: 1, title: { romaji: titreAniList }, synonyms: [] }] } } } }));
    await page.route(/\/anilist\/public\/note/, (r) => r.fulfill({ json: { data: { Media: null } } }));
    const demandes = [];
    await page.route(/\/anilist\/public\/relations/, (r) => { demandes.push(r.request().url()); return r.fulfill({ json: { data: { Media: { id: 1, relations: { edges: LIENS } } } } }); });
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [{ mangaId: 'zero', source: 'mangadex', title: 'Alpha Zéro', cover: '' }] }));
    await page.goto('/serie.html?id=rel-e2e&source=mangadex');
    return demandes;
}

test('suite, préquelle et anime, dans l’ordre utile', async ({ page }) => {
    await ouvrir(page, 'Alpha');
    const cartes = page.locator('#relationsBlock .sim-card');
    await expect(cartes).toHaveCount(3);
    await expect(cartes.nth(0)).toContainText('Suite');
    await expect(cartes.nth(0).locator('.sim-nom')).toHaveText('Alpha Suite <b>');
    await expect(cartes.nth(0)).toHaveAttribute('href', /recherche\.html\?q=Alpha/);
    await expect(cartes.nth(1)).toContainText('dans ta bibliothèque');
    await expect(cartes.nth(1)).toHaveAttribute('href', 'serie.html?id=zero&source=mangadex');
    await expect(cartes.nth(2)).toContainText('Anime, 2010');
    await expect(cartes.nth(2)).toHaveAttribute('href', 'https://anilist.co/anime/5');
    await expect(cartes.nth(2)).toHaveAttribute('rel', /noopener/);
    if (process.env.INKO_CAPTURE) { await cartes.first().scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.INKO_CAPTURE }); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('un titre seulement ressemblant ne montre aucune relation', async ({ page }) => {
    const demandes = await ouvrir(page, 'Alpha et Oméga');
    await expect(page.locator('#commentsBlock')).toBeVisible();
    await page.waitForTimeout(1000);
    expect(demandes).toEqual([]);
    await expect(page.locator('#relationsBlock')).toBeHidden();
});
