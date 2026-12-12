// FEA-17 : le bouton des Paramètres produit bien un fichier MyAnimeList.
// AniList et la bibliothèque sont simulés.
'use strict';
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

test.use({ serviceWorkers: 'block' });

test('emporter sa liste : le fichier, et ce qui est laissé de côté', async ({ page }) => {
    await page.route('**/api/**/me/favorites**', r => r.fulfill({ json: [
        { mangaId: 'a', title: 'Berserk', source: 'mangadex', status: 'reading' },
        { mangaId: 'b', title: 'Titre inconnu', source: 'mangadex', status: 'reading' }] }));
    await page.route('**/api/**/me/progress', r => r.fulfill({ json: { a: { chapter: '12' } } }));
    await page.route('**/api/**/me/ratings', r => r.fulfill({ json: [{ mangaId: 'a', rating: 9 }] }));
    await page.route('**/api/**/me/anilist-links', r => r.fulfill({ json: {} }));
    await page.route('**/api/**/anilist/public/recherche**', r => r.fulfill({ json: { data: { Page: { media:
        /Berserk/.test(r.request().url()) ? [{ id: 30002, title: { romaji: 'Berserk' }, synonyms: [] }] : [] } } } }));
    await page.route('**/api/**/anilist/public/mal**', r => r.fulfill({ json: { data: { Page: { media: [{ id: 30002, idMal: 2 }] } } } }));
    await passerPremierLancement(page);
    await page.goto('/parametres.html');
    const bouton = page.locator('#btnExportMal');
    await bouton.waitFor({ state: 'attached' });
    await page.waitForTimeout(1500);
    const attendu = page.waitForEvent('download');
    await bouton.dispatchEvent('click');
    const fichier = await attendu;
    expect(fichier.suggestedFilename()).toMatch(/^inko-myanimelist-.*\.xml$/);
    const xml = fs.readFileSync(await fichier.path(), 'utf8');
    expect(xml).toContain('<manga_mangadb_id>2</manga_mangadb_id>');
    expect(xml).toContain('<my_read_chapters>12</my_read_chapters>');
    expect(xml).not.toContain('Titre inconnu');
    const zone = page.locator('#exportMalZone');
    await expect(zone).toContainText('1 série(s) dans le fichier');
    await expect(zone).toContainText('1 série(s) laissée(s) de côté');
    await zone.scrollIntoViewIfNeeded();
    if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE });
});
