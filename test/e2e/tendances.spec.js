'use strict';
// DEC-10 : la page Tendances. AniList et les sources sont simulés.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { pireContraste } = require('../helpers/fond-reel');
const { bloquantes } = require('../helpers/axe');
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
        await expect(rangs).toHaveCount(9);
        await expect(rangs.first()).toContainText('tout 1');
        await expect(rangs.first()).toContainText('Action, Drame · 8,4 / 10');
        // Une série déjà au classement n'est pas montrée deux fois.
        await expect(page.locator('#tdNeuf .td-neuve')).toHaveCount(1);
        await page.getByRole('button', { name: 'Voir la suite du classement' }).click();
        await expect(rangs).toHaveCount(12);
        await expect(rangs.nth(9)).toBeFocused();
        await expect(rangs.nth(9)).toContainText('tout 10');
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

// UXD-105 : les épisodes des sept jours, rangés par jour. Nous sommes le mardi 1er décembre 2026.
const le = (j, h) => `2026-12-0${j}T${String(h).padStart(2, '0')}:00:00Z`;
const SEMAINE = [[1, 21], [2, 15], [4, 16], [4, 15], [4, 17], [4, 18], [4, 19], [6, 8]].map(([j, h], i) => oeuvre(50 + i, `Jour ${j} ${h}h`, { anime: anime({ debut: '2026-10-05', episode: 9, le: le(j, h) }) }));
const ouvrirSemaine = async (page, w, h) => {
    await page.setViewportSize({ width: w, height: h });
    await figer(page, 'light');
    await page.route(/\/api\/tendances/, (r) => r.fulfill({ json: r.request().url().includes('/saison') ? { oeuvres: [...SEMAINE, oeuvre(90, 'Plus tard', { anime: anime() })] } : { montent: [], nouvelles: [] } }));
    await page.goto('/tendances.html');
    await expect(page.locator('.td-semaine')).toBeVisible();
};
test('la semaine, sur un grand écran : sept colonnes, l’heure dans l’ordre', async ({ page }) => {
    await ouvrirSemaine(page, 1280, 900);
    const jours = page.locator('.td-jour:visible');
    await expect(jours).toHaveCount(7);
    await expect(page.locator('.td-jours')).toBeHidden();
    await expect(jours.nth(2)).toContainText('Rien');
    await expect(jours.nth(3).getByRole('heading')).toContainText('vendredi 4 décembre');
    await expect(jours.nth(3).locator('b').nth(1)).toHaveText('Jour 4 15h');
    await expect(jours.nth(3).locator('.td-ep:visible')).toHaveCount(4);
    await jours.nth(3).getByRole('button', { name: '1 de plus' }).click();
    await expect(jours.nth(3).locator('.td-ep:visible')).toHaveCount(5);
    await expect(jours.nth(3).locator('.td-ep').nth(4)).toBeFocused();
    await expect(page.locator('.td-reste .td-carte')).toHaveCount(1);
    const axe = await bloquantes(page);
    expect(axe.nombre, axe.rapport).toBe(0);
});
test('la semaine, au téléphone : un jour à la fois', async ({ page }) => {
    await ouvrirSemaine(page, 390, 844);
    await expect(page.locator('.td-jour:visible')).toHaveCount(1);
    await expect(page.locator('.td-ep:visible')).toHaveCount(1);
    const bande = page.getByRole('group', { name: 'Jour' });
    await expect(bande.getByRole('button', { name: 'jeudi 3 décembre' })).toBeDisabled();
    for (const b of await bande.getByRole('button').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await bande.getByRole('button', { name: 'dimanche 6 décembre' }).click();
    await expect(page.locator('.td-ep:visible')).toHaveCount(1);
    await expect(page.locator('.td-ep:visible')).toContainText('Jour 6 8h');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const axe = await bloquantes(page);
    expect(axe.nombre, axe.rapport).toBe(0);
});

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
        for (const sel of ['.td-une .td-numero', '.td-une b', '.td-une small', '.td-deux .td-numero', '.td-deux b', '.td-deux small']) {
            // Au milieu de l'écran : la barre du bas ne doit pas être mesurée à la place du texte.
            await page.locator(sel).first().evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
            expect(await pireContraste(page, sel), `${sel} en ${width} px`).toBeGreaterThanOrEqual(4.5);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} px`).toBe(true);
    }
});

test('AniList muet : une seule carte le dit, le reste de la page sert, et tout revient d’un geste', async ({ page }) => {
    await figer(page, 'light');
    let panne = true;
    await page.route(/\/api\/tendances/, (r) => (panne ? r.fulfill({ status: 502, json: { error: 'AniList ne répond pas pour le moment.', code: 'TENDANCES_INDISPONIBLES' } })
        : r.fulfill({ json: r.request().url().includes('/saison') ? { oeuvres: SAISON } : { montent: [], nouvelles: [] } })));
    await page.goto('/tendances.html');
    const carte = page.locator('#tdPanne [role="alert"]');
    await expect(carte.getByRole('heading')).toHaveText('AniList ne répond pas');
    await expect(page.locator('#tdPage [role="alert"]:visible')).toHaveCount(1);
    await expect(page.getByRole('heading', { name: 'Adaptés en anime' })).toBeHidden();
    await expect(page.locator('#tdGenres')).toBeHidden();
    await expect(page.getByRole('link', { name: /Parcours de lecture/ })).toBeInViewport();
    // Encore muet : la carte revient, une seule fois.
    await carte.getByRole('button', { name: 'Réessayer' }).click();
    await expect(carte).toBeVisible();
    panne = false;
    await carte.getByRole('button', { name: 'Réessayer' }).click();
    await expect(page.locator('#tdAnime .td-carte')).toHaveCount(12);
    await expect(page.locator('#tdPanne')).toBeHidden();
    await expect(page.locator('#tdGenres')).toBeVisible();
});

test('le PC en panne n’est pas AniList : la carte ne l’accuse pas', async ({ page }) => {
    await figer(page, 'light');
    await page.route(/\/api\/tendances/, (r) => r.fulfill({ status: 500, json: { error: 'panne simulée' } }));
    await page.goto('/tendances.html');
    await expect(page.locator('#tdPanne [role="alert"]')).toContainText('Le serveur a rencontré un problème');
    await expect(page.locator('#tdPage [role="alert"]:visible')).toHaveCount(1);
    await expect(page.locator('#tdPanne')).not.toContainText('AniList');
});

test('une seule partie manque : elle seule le dit', async ({ page }) => {
    await figer(page, 'light');
    await page.route(/\/api\/tendances/, (r) => (r.request().url().includes('/saison') ? r.fulfill({ status: 502, json: { error: 'AniList ne répond pas pour le moment.', code: 'TENDANCES_INDISPONIBLES' } })
        : r.fulfill({ json: { montent: [], nouvelles: [] } })));
    await page.goto('/tendances.html');
    await expect(page.locator('#tdAnime [role="alert"]')).toBeVisible();
    await expect(page.locator('#tdPanne')).toBeHidden();
    await expect(page.locator('#tdGenres')).toBeVisible();
});

test('en anglais, saisons et dates comprises', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('inko_lang', 'en'));
    await ouvrir(page, 1280, 900);
    await expect(page.locator('#tdSaison')).toHaveText('Fall 2026');
    await expect(page.locator('#tdAnime .td-carte').first()).toContainText('Anime from 4 January');
    await expect(page.locator('#tdAnime .td-carte').nth(2)).toContainText('Episode 9 on Friday');
    await expect(page.getByRole('button', { name: 'Show the other 3' })).toBeVisible();
});
