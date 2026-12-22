// ============================================================
// test/e2e/serie-reprise.spec.js — « Où en étais-tu ? » (FIC-16)
// ------------------------------------------------------------
// Une série laissée de côté rappelle où l'on en était. La règle qui compte :
// rien de ce qui est montré ne va plus loin que l'endroit où l'on s'est arrêté.
// ============================================================
'use strict';

const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');

test.use({ serviceWorkers: 'block', locale: 'fr-FR', timezoneId: 'Europe/Paris', reducedMotion: 'reduce' });

const NOTES = [
    { id: 1, mangaId: 'ref-0', chapterId: 'c2', chapterNum: '2', page: 7, body: 'Le passeur connaît son nom.', createdAt: '2026-11-07T10:00:00Z' },
    { id: 2, mangaId: 'ref-0', chapterId: 'c9', chapterNum: '9', page: 1, body: 'Je sais enfin qui est le passeur.', createdAt: '2026-11-07T11:00:00Z' },
];

/** La fiche, avec une lecture arrêtée `page` au chapitre 3, le `quand` donné (la page est au 1er décembre). */
async function ouvrir(page, { quand = '2026-11-08T10:00:00Z', source = 'weebcentral', p = 12, notes = NOTES } = {}) {
    await figer(page, 'light');
    const json = (motif, corps) => page.route(motif, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: corps }) : r.fulfill({ json: {} })));
    await json(/\/api\/me\/progress(\?|$)/, { 'ref-0': { chapterId: 'c3', chapter: '3', page: p, totalPages: 20, source, updatedAt: quand } });
    await json(/\/api\/me\/notes/, { notes });
    await page.route(/\/chapters\/([^/]+)\/pages/, (r) => r.fulfill({ json: { pages: Array.from({ length: 20 }, (_, n) => ({ url: `https://planches.invalid/${n + 1}.jpg` })) } }));
    await json(/\/chapters\/[^/]+\/text/, { title: 'Chapitre 3', content: Array.from({ length: 100 }, (_, n) => `<p>Phrase numéro ${n + 1}.</p>`).join('') });
    await page.goto(`/serie.html?id=ref-0&source=${source}`);
    await expect(page.locator('#btnResume')).toBeVisible();
}
const bloc = (page) => page.locator('#serieReprise');
const numeros = (page) => bloc(page).locator('.ser-planches span').allTextContents();

test('après trois semaines, les dernières planches vues et la dernière note, rien de plus loin', async ({ page }) => {
    await ouvrir(page);
    await expect(bloc(page).getByRole('heading', { name: 'Où en étais-tu ?' })).toBeVisible();
    await expect(bloc(page)).toContainText('il y a 3 semaines');
    expect(await numeros(page)).toEqual(['8', '9', '10', '11', '12']);
    await expect(bloc(page)).toContainText('Le passeur connaît son nom.');
    await expect(bloc(page)).not.toContainText('Je sais enfin');   // note prise au chapitre 9
    await expect(bloc(page).getByRole('link', { name: 'Rouvrir la page 9' })).toHaveAttribute('href', /chapter=c3.*page=9/);
});

test('à peine entamé, le chapitre laisse voir la fin du précédent', async ({ page }) => {
    await ouvrir(page, { p: 1 });
    await expect(bloc(page)).toContainText('La fin du chapitre 2');
    expect(await numeros(page)).toEqual(['16', '17', '18', '19', '20']);
});

test('un roman montre ses dernières phrases lues, jamais la suivante', async ({ page }) => {
    await ouvrir(page, { source: 'gutenberg', p: 50, notes: [] });
    const extrait = await bloc(page).locator('.ser-extrait').textContent();
    const vues = [...extrait.matchAll(/numéro (\d+)/g)].map((m) => +m[1]);
    expect(Math.max(...vues)).toBeLessThanOrEqual(52);
    expect(Math.max(...vues)).toBeGreaterThan(45);
});

test('une lecture récente ne rappelle rien, sauf si on le demande', async ({ page }) => {
    await ouvrir(page, { quand: '2026-11-29T10:00:00Z' });
    await expect(bloc(page)).toHaveCount(0);
    await page.locator('#btnMore').click();
    await page.getByRole('menuitem', { name: 'Où en étais-je ?' }).click();
    await expect(bloc(page).locator('.ser-planches li')).toHaveCount(5);
});

test('masqué, il ne revient pas pour la même pause ; après une nouvelle lecture, si', async ({ page }) => {
    await ouvrir(page);
    await bloc(page).getByRole('button', { name: 'Masquer ce rappel' }).click();
    await expect(bloc(page)).toHaveCount(0);
    await page.reload();
    await expect(page.locator('#btnResume')).toBeVisible();
    await expect(bloc(page)).toHaveCount(0);
    await page.route(/\/api\/me\/progress(\?|$)/, (r) => r.fulfill({ json: { 'ref-0': { chapterId: 'c3', chapter: '3', page: 14, totalPages: 20, source: 'weebcentral', updatedAt: '2026-11-10T10:00:00Z' } } }));
    await page.reload();
    await expect(bloc(page).locator('.ser-planches li')).toHaveCount(5);
});

test('le bloc ne gêne ni l’accessibilité, ni la largeur du téléphone', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await ouvrir(page);
    await expect(bloc(page).locator('.ser-planches li')).toHaveCount(5);
    const { nombre, rapport } = await bloquantes(page);
    expect(nombre, rapport).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    // La planche où l'on s'est arrêté est au bout : c'est elle qu'on voit d'abord.
    await expect(bloc(page).getByRole('link', { name: 'Rouvrir la page 12' })).toBeInViewport({ ratio: 0.9 });
});
