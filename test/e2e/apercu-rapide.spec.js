// DEC-07 : l'aperçu rapide — résumé, genres, chapitres, « Ajouter », sans quitter la grille.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const src = (id, name) => ({ id, name, type: 'manga', capabilities: ['search', 'popular'] });
const SERIES = [
    { id: 'ar-a', title: 'Aube rapide', author: 'Autrice', status: 'ongoing', tags: ['Aventure'], cover: '' },
    { id: 'ar-b', title: 'Brume rapide', author: 'Autrice', status: 'completed', tags: ['Drame'], cover: '' },
];

test.afterEach(async ({ page }) => {
    await page.evaluate(async () => { try { await window.API?.me?.removeFavorite('ar-a'); } catch (e) { /* pas ajoutée */ } }).catch(() => {});
});

test('l’aperçu s’ouvre du menu et au clavier, et ajoute sans quitter la grille', async ({ page }) => {
    test.setTimeout(60000);
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [src('mangadex', 'Une')] }));
    await page.route(/\/api\/(sources\/[^/]+\/)?mangas\/(search|popular)/, (r) => r.fulfill({ json: { total: 2, results: SERIES } }));
    await page.route(/\/api\/sources\/[^/]+\/mangas\/ar-a(\?|$)/, (r) => r.fulfill({ json: {
        id: 'ar-a', title: 'Aube rapide', author: 'Autrice', status: 'ongoing', year: 2021,
        description: 'Une traversée à l’aube. ' + 'Encore. '.repeat(120), tags: ['Aventure', 'Fantastique'], cover: '' } }));
    await page.route(/\/api\/sources\/[^/]+\/mangas\/ar-a\/chapters/, (r) => r.fulfill({ json: {
        total: 3, results: [{ id: 'c3', chapter: '3' }, { id: 'c2', chapter: '2' }, { id: 'c1', chapter: '1' }] } }));

    await page.goto('/catalogue.html');
    const carte = page.locator('#resultsGrid .manga-card', { hasText: 'Aube rapide' });
    await expect(carte).toBeVisible();
    await carte.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Aperçu rapide' }).click();

    const apercu = page.getByRole('dialog', { name: 'Aube rapide' });
    await expect(apercu.locator('.ar-chap')).toHaveText('3 chapitres · dernier : 3');
    await expect(apercu.locator('.ar-meta').first()).toHaveText('Autrice · En cours · 2021');
    await expect(apercu.getByRole('link', { name: 'Fantastique' })).toHaveAttribute('href', 'genre.html?nom=Fantastique');
    const resume = await apercu.locator('.ar-resume').innerText();
    expect(resume.startsWith('Une traversée à l’aube.')).toBe(true);
    expect(resume.length).toBeLessThanOrEqual(601);

    await apercu.getByRole('button', { name: 'Ajouter à ma bibliothèque' }).click();
    await expect(apercu.getByRole('button', { name: 'Ajoutée à ta bibliothèque' })).toBeVisible();
    await expect(carte.locator('.card-fav-btn')).toHaveClass(/is-fav/);
    expect(new URL(page.url()).pathname).toBe('/catalogue.html');

    await page.keyboard.press('Escape');
    await expect(apercu).toBeHidden();

    // Au clavier : Espace sur le lien de la carte.
    await carte.locator('.manga-card-link').focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('dialog', { name: 'Aube rapide' })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Aube rapide' }).getByRole('button', { name: 'Dans ta bibliothèque' })).toBeVisible();
    await page.getByRole('dialog', { name: 'Aube rapide' }).getByRole('button', { name: 'Ouvrir la fiche' }).click();
    await page.waitForURL(/serie\.html\?id=ar-a/);
});
