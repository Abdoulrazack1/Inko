'use strict';
// DEC-10 : la page Tendances. AniList et les sources sont simulés.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { pireContraste } = require('../helpers/fond-reel');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const oeuvre = (id, titre, o = {}) => ({ id, titre, titres: [titre], couverture: `https://s4.anilist.co/${id}.jpg`, genres: ['Action', 'Drame'], note: 8.4, debut: '2026-11-03', ...o });
const anime = (o = {}) => ({ debut: '2027-01-04', episode: null, le: null, film: false, ...o });
const SAISON = [
    oeuvre(1, 'Kaze no Uta', { anime: anime() }),   // déjà dans la bibliothèque simulée
    oeuvre(2, 'L’<b>Aube</b>', { anime: anime({ film: true }) }),
    oeuvre(3, 'Le Col', { anime: anime({ debut: '2026-10-05', episode: 9, le: '2026-12-04T15:00:00Z' }) }),
    ...Array.from({ length: 12 }, (_, i) => oeuvre(10 + i, 'Suite ' + i, { anime: anime({ debut: null }) })),
];
async function ouvrir(page, width, height) {
    await page.setViewportSize({ width, height });
    await figer(page, 'light');                       // nous sommes le 1er décembre 2026
    const demandes = [];
    await page.route(/\/api\/tendances/, (r) => {
        const u = new URL(r.request().url());
        demandes.push(u.pathname.split('/api')[1] + u.search);
        if (u.pathname.endsWith('/saison')) return r.fulfill({ json: { oeuvres: u.searchParams.get('annee') === '2026' ? SAISON : [] } });
        const g = u.searchParams.get('genre') || 'tout';
        return r.fulfill({ json: { montent: Array.from({ length: 12 }, (_, i) => oeuvre(100 + i, `${g} ${i + 1}`)), nouvelles: [oeuvre(100, `${g} 1`), oeuvre(200, `Neuve ${g}`)] } });
    });
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [
        { id: 'weebcentral', name: 'Weeb Central', lang: 'en', type: 'manga', sorts: ['popularity', 'added'] }, { id: 'autre', name: 'Autre', lang: 'fr', type: 'manga', sorts: ['added'] },
        { id: 'muette', name: 'Sans ajout', lang: 'fr', type: 'manga', sorts: ['popularity'] }] }));
    await page.goto('/tendances.html');
    return demandes;
}

for (const [nom, width, height] of /** @type {[string, number, number][]} */ ([['bureau', 1280, 900], ['téléphone', 390, 844]])) {
    test(`la saison, le classement et les nouveautés : ${nom}`, async ({ page }) => {
        const demandes = await ouvrir(page, width, height);
        const saison = page.getByRole('region', { name: 'Adaptés en anime' }), cartes = saison.locator('.td-carte');
        await expect(page.locator('#tdSaison')).toHaveText('Automne 2026');
        const vues = width < 560 ? 6 : 12;
        await expect(cartes).toHaveCount(vues);
        await expect(cartes.nth(0)).toContainText('Anime dès le 4 janvier');
        await expect(cartes.nth(0)).toContainText('Dans ta bibliothèque');
        await expect(cartes.nth(0)).toHaveAttribute('href', 'serie.html?id=ref-1&source=weebcentral');
        await expect(cartes.nth(1)).toContainText('L’<b>Aube</b>');
        await expect(cartes.nth(1)).toContainText('Film dès le 4 janvier');
        await expect(cartes.nth(2)).toContainText('Épisode 9 vendredi');
        await expect(cartes.nth(2)).toHaveAttribute('href', 'recherche.html?q=Le%20Col');
        await expect(cartes.nth(3)).toContainText('Anime cette saison');
        await saison.getByRole('button', { name: `Voir les ${15 - vues} autres` }).click();
        await expect(cartes).toHaveCount(15);
        await expect(cartes.nth(vues)).toBeFocused();

        const rangs = page.locator('.td-rang');
        await expect(rangs).toHaveCount(10);
        await expect(rangs.first()).toContainText('tout 1');
        await expect(rangs.first()).toContainText('Action, Drame · 8,4 / 10');
        // Une série déjà au classement n'est pas montrée deux fois.
        await expect(page.locator('#tdNeuf .td-carte')).toHaveCount(1);
        await page.getByRole('button', { name: 'Romans' }).click();
        await expect(rangs.first()).toContainText('roman 1');
        await expect(page.getByRole('button', { name: 'Romans' })).toBeFocused();
        await expect(page).toHaveURL(/genre=roman/);

        await expect(page.locator('#tdSourceChoix button')).toHaveText(['Weeb Central', 'Autre']);
        await expect(page.locator('#tdSource .td-carte')).toHaveCount(8);
        await expect(page.locator('#tdSource .td-carte').first()).toHaveAttribute('href', 'serie.html?id=ref-0&source=weebcentral');

        await page.getByRole('button', { name: 'Saison suivante' }).click();
        await expect(page.locator('#tdSaison')).toHaveText('Hiver 2027');
        await expect(page.getByRole('heading', { name: 'Rien d’annoncé pour cette saison' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Saison suivante' })).toBeDisabled();
        expect(demandes).toEqual(['/tendances/saison?saison=FALL&annee=2026', '/tendances', '/tendances?genre=roman', '/tendances/saison?saison=WINTER&annee=2027']);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
}

// UXD-87 : la première du classement en affiche, sur la plus claire des couvertures.
test('la première du classement se lit sur une couverture toute blanche', async ({ page }) => {
    for (const [width, height] of /** @type {[number, number][]} */ ([[1280, 900], [768, 1024], [390, 844]])) {
        await ouvrir(page, width, height);
        await page.route(/\/api\/img\?|\.invalid\/|anilist\.co\//, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#fff"/></svg>' }));
        await page.reload();
        const une = page.locator('.td-une');
        await expect(une.locator('.td-couv img')).toBeVisible();
        await expect(une.getByRole('link')).toHaveAttribute('href', 'recherche.html?q=tout%201');
        await page.waitForTimeout(300);
        for (const sel of ['.td-une .td-numero', '.td-une b', '.td-une small'])
            expect(await pireContraste(page, sel), `${sel} en ${width} px`).toBeGreaterThanOrEqual(4.5);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} px`).toBe(true);
    }
});

test('AniList muet : chaque partie le dit, et se redemande', async ({ page }) => {
    await figer(page, 'light');
    let panne = true;
    await page.route(/\/api\/tendances/, (r) => (panne ? r.fulfill({ status: 502, json: { error: 'AniList ne répond pas pour le moment.', code: 'TENDANCES_INDISPONIBLES' } })
        : r.fulfill({ json: r.request().url().includes('/saison') ? { oeuvres: SAISON } : { montent: [], nouvelles: [] } })));
    await page.goto('/tendances.html');
    await expect(page.locator('#tdAnime [role="alert"]')).toBeVisible();
    panne = false;
    await page.locator('#tdAnime').getByRole('button', { name: /Réessayer/ }).click();
    await expect(page.locator('#tdAnime .td-carte')).toHaveCount(12);
});

test('en anglais, saisons et dates comprises', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('inko_lang', 'en'));
    await ouvrir(page, 1280, 900);
    await expect(page.locator('#tdSaison')).toHaveText('Fall 2026');
    await expect(page.locator('#tdAnime .td-carte').first()).toContainText('Anime from 4 January');
    await expect(page.locator('#tdAnime .td-carte').nth(2)).toContainText('Episode 9 on Friday');
    await expect(page.getByRole('button', { name: 'Show the other 3' })).toBeVisible();
});
