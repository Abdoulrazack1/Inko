// DEC-02 : filtres avancés de la recherche globale (genres gardés ou
// écartés, années, langues, sources), gardés dans l'adresse.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const src = (id, name) => ({ id, name, type: 'manga', capabilities: ['search'] });
const PAR_SOURCE = {
    alpha: [
        { id: 'a1', title: 'Lame du Nord', tags: ['Action', 'Drame'], langs: ['fr'], year: 2012, status: 'completed' },
        { id: 'a2', title: 'Rires d’été', tags: ['Comédie', 'Romance'], langs: ['fr', 'en'], year: 2019, status: 'ongoing' },
    ],
    beta: [
        { id: 'b1', title: 'Lame du nord', tags: ['action'], langs: ['en'], year: 2012 },
        { id: 'b2', title: 'Ciel de cendres', tags: ['Action', 'Romance'], langs: ['en'], year: 2021, status: 'ongoing' },
        { id: 'b3', title: 'Sans date', tags: ['Comedie'], langs: ['en'] },
    ],
};

// Le meilleur résultat, quand il est montré en grand, compte comme les autres.
const OEUVRES = '.se-card, .se-meilleur';

async function ouvrir(page, adresse, attendues = 4) {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [src('alpha', 'Alpha'), src('beta', 'Beta')] }));
    await page.route(/\/api\/sources\/[^/]+\/mangas\/search/, (r) => {
        const id = r.request().url().match(/sources\/([^/]+)/)[1];
        return r.fulfill({ json: { results: PAR_SOURCE[id] || [], total: (PAR_SOURCE[id] || []).length } });
    });
    await page.goto(adresse);
    await expect(page.locator(OEUVRES)).toHaveCount(attendues, { timeout: 20000 });
}

test('garder un genre, en écarter un autre, borner les années, puis tout effacer', async ({ page }) => {
    await ouvrir(page, '/recherche.html?q=lame');
    const panneau = page.locator('#seFiltres');
    await panneau.locator('summary').click();
    // « Action » et « action », « Comédie » et « Comedie » : un seul genre chacun.
    await expect(panneau.locator('[data-genre="action"]')).toHaveText('Action · 2');
    await expect(panneau.locator('[data-genre="comedie"]')).toHaveText('Comédie · 2');

    await panneau.locator('[data-genre="action"]').click();
    await expect(page.locator(OEUVRES)).toHaveCount(2);
    await expect(page.locator('[data-genre="action"]')).toBeFocused();
    await expect(page.locator('[data-genre="action"]')).toHaveAccessibleName(/Action · 2\s*: gardé$/);

    await page.locator('[data-genre="romance"]').click();   // gardé
    await page.locator('[data-genre="romance"]').click();   // écarté
    await expect(page.locator('[data-genre="romance"]')).toHaveAccessibleName(/Romance · 2\s*: écarté$/);
    await expect(page.locator(OEUVRES)).toHaveCount(1);
    await expect(page.locator(OEUVRES)).toContainText('Lame du Nord');
    await expect(page.locator('#seFiltres .se-filtres-n')).toHaveText('2');
    expect(new URL(page.url()).searchParams.get('g')).toBe('action,-romance');

    await page.locator('#seFiltresRaz').click();
    await expect(page.locator(OEUVRES)).toHaveCount(4);
    await page.locator('#seAnMin').fill('2015');
    await page.locator('#seAnMin').press('Enter');
    await page.locator('#seAnMin').blur();
    // Sans année, « Sans date » ne passe pas un filtre d'années.
    await expect(page.locator(OEUVRES)).toHaveCount(2);
    expect(new URL(page.url()).searchParams.get('an')).toBe('2015-');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('langue et source, retrouvées depuis l’adresse', async ({ page }) => {
    // FR chez n'importe quelle source, ET présente chez Beta : seule « Lame du Nord ».
    await ouvrir(page, '/recherche.html?q=lame&l=fr&s=beta', 1);
    // Ouvert d'emblée, puisque des filtres sont posés.
    await expect(page.locator('#seFiltres')).toHaveAttribute('open', '');
    await expect(page.locator('[data-langue="fr"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-source="beta"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(OEUVRES)).toContainText('Lame du Nord');
    await page.locator('[data-source="beta"]').click();
    await expect(page.locator(OEUVRES)).toHaveCount(2);
    expect(new URL(page.url()).searchParams.get('s')).toBeNull();
});

// UXD-47 : un seul champ, une rangée d'outils, et les résultats tout de suite.
test('au PC, un seul champ et les résultats près du haut ; « / » y mène', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await ouvrir(page, '/recherche.html?q=lame');
    await expect(page.locator('#headerSearch')).toBeHidden();
    await expect(page.locator('#seHist')).toBeHidden();   // une recherche est affichée
    const haut = (s) => page.locator(s).first().evaluate((e) => e.getBoundingClientRect().top);
    expect(await haut(OEUVRES)).toBeLessThan(260);
    expect(Math.abs(await haut('#seFiltres summary') - await haut('[data-statut="completed"]'))).toBeLessThan(8);
    // Ouvert, le panneau prend sa ligne sous les outils.
    await page.locator('#seFiltres summary').click();
    expect((await page.locator('#seFiltres').boundingBox()).width).toBeGreaterThan(900);
    await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).blur());
    await page.keyboard.press('/');
    await expect(page.locator('#seInput')).toBeFocused();
    // Un statut allumé s'éteint au second appui.
    await page.locator('[data-statut="completed"]').click();
    await expect(page.locator(OEUVRES)).toHaveCount(1);
    await expect(page.locator('[data-statut="completed"]')).toBeFocused();
    await page.locator('[data-statut="completed"]').click();
    await expect(page.locator(OEUVRES)).toHaveCount(4);
});

// UXD-70 : sans titre en tête, la page donne de quoi partir.
test('champ vidé : récentes, genres et populaires', async ({ page }) => {
    await page.route(/\/tags(\?|$)/, (r) => r.fulfill({ json: [{ id: 'g1', name: 'Tranche de vie', group: 'genre' }, { id: 't1', name: 'Cuisine', group: 'theme' }, { id: 'g2', name: 'Hentai', group: 'genre' }] }));
    await ouvrir(page, '/recherche.html?q=lame');
    await page.getByRole('button', { name: 'Effacer', exact: true }).click();
    await expect(page.locator('#seInput')).toBeFocused();
    await expect(page.locator('#seInput')).toHaveValue('');
    await expect(page).toHaveURL(/recherche\.html$/);
    await expect(page.getByRole('button', { name: 'Effacer', exact: true })).toBeHidden();
    const genres = page.getByRole('region', { name: 'Par genre' }).getByRole('link');
    await expect(genres).toHaveText(['Tranche de vie']);      // ni thème, ni titre pour adultes
    await expect(genres).toHaveAttribute('href', 'genre.html?nom=Tranche%20de%20vie');

    const recentes = page.getByRole('region', { name: 'Recherches récentes' });
    await recentes.getByRole('button', { name: 'lame', exact: true }).click();
    await expect(page.locator(OEUVRES)).toHaveCount(4);
    await expect(recentes).toBeHidden();
    await page.locator('#seInput').fill('');
    await recentes.getByRole('button', { name: 'Retirer « lame »' }).click();
    await expect(recentes.getByRole('button', { name: 'lame', exact: true })).toHaveCount(0);
});

// UXD-106 : ce qu'on cherchait, en grand, et de quoi le lire ou le suivre tout de suite.
for (const [largeur, theme] of /** @type {[number, 'light' | 'dark'][]} */ ([[1280, 'light'], [390, 'dark']])) test(`le meilleur résultat en grand, suivi d’un geste — ${largeur} px`, async ({ page }) => {
    await page.setViewportSize({ width: largeur, height: 844 });
    const suivis = [];
    await page.route(/\/me\/favorites$/, (r) => {
        if (r.request().method() !== 'POST') return r.continue();
        suivis.push(r.request().postDataJSON());
        return r.fulfill({ status: 201, json: { ok: true } });
    });
    // Les sources peuvent répondre avant que le hub ait dit qui est là.
    await page.route(/\/auth\/local$/, async (r) => { await new Promise((ok) => { setTimeout(ok, 800); }); await r.continue(); });
    await page.addInitScript((t) => { const p = JSON.parse(localStorage.getItem('mh_prefs') || '{}'); localStorage.setItem('mh_prefs', JSON.stringify({ ...p, theme: t })); }, theme);
    await ouvrir(page, '/recherche.html?q=lame');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const une = page.getByRole('article', { name: 'Meilleur résultat' });
    await expect(une.getByRole('heading')).toHaveText('Lame du Nord');
    await expect(une).toContainText('2012 · Terminé · Action · Drame');
    await expect(une.getByRole('link', { name: 'Ouvrir la fiche' })).toHaveAttribute('href', 'serie.html?id=a1&source=alpha');
    await expect(une.getByRole('listitem')).toHaveText(['Alpha', 'Beta']);
    await expect(page.locator('.se-grid .se-card')).toHaveCount(3);
    const axe = await bloquantes(page);
    expect(axe.nombre, axe.rapport).toBe(0);

    await une.getByRole('button', { name: 'Suivre' }).click();
    await expect(une).toContainText('Dans ta bibliothèque');
    await expect(une.getByRole('link', { name: 'Ouvrir la fiche' })).toBeFocused();
    expect(suivis).toEqual([expect.objectContaining({ mangaId: 'a1', title: 'Lame du Nord', source: 'alpha' })]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // Un filtre qui ne laisse que deux œuvres : la grille suffit.
    await page.locator('#seFiltres summary').click();
    await page.locator('[data-genre="action"]').click();
    await expect(une).toHaveCount(0);
    await expect(page.locator('.se-grid .se-card')).toHaveCount(2);
    // Présente sur deux sources : on choisit laquelle ouvrir.
    await page.locator('.se-grid').getByRole('button', { name: '2 sources' }).click();
    await page.getByRole('menuitem', { name: 'Beta' }).click();
    await expect(page).toHaveURL(/serie\.html\?id=b1&source=beta$/);
});

test('les sources interrogées : au bout du champ, tout reprendre d’un geste, Échap referme', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 844 });
    await ouvrir(page, '/recherche.html?q=lame');
    const bloc = page.locator('#seSources');
    await bloc.locator('summary').click();
    await page.getByRole('checkbox', { name: 'Beta' }).uncheck();
    await expect(page.locator('#seSourcesTitre')).toHaveText('1 source sur 2');
    await expect(page.locator(OEUVRES)).toHaveCount(2);
    await bloc.getByRole('button', { name: 'Toutes', exact: true }).click();
    await expect(page.getByRole('checkbox', { name: 'Beta' })).toBeChecked();
    await expect(page.locator('#seSourcesTitre')).toHaveText('Toutes les sources');
    await expect(page.locator(OEUVRES)).toHaveCount(4);
    await page.keyboard.press('Escape');
    await expect(bloc).not.toHaveAttribute('open', '');
    await expect(bloc.locator('summary')).toBeFocused();
    // Toucher ailleurs referme aussi.
    await bloc.locator('summary').click();
    await page.locator('#seSub').click({ position: { x: 4, y: 4 } });
    await expect(bloc).not.toHaveAttribute('open', '');
});

test('un seul résultat est montré en grand, et une série commencée reprend au bon chapitre', async ({ page }) => {
    await page.route('**/api/me/progress', (r) => r.fulfill({ json: { b2: { chapterId: 'c7', chapter: '7', source: 'beta', page: 2, updatedAt: '2026-12-12T10:00:00Z' } } }));
    await page.route('**/api/me/favorites', (r) => r.fulfill({ json: [{ mangaId: 'b2', source: 'beta', title: 'Ciel de cendres' }] }));
    await ouvrir(page, '/recherche.html?q=ciel&g=romance,-comedie', 1);
    const grand = page.locator('.se-meilleur');
    await expect(grand.locator('h2')).toHaveText('Ciel de cendres');
    const reprendre = grand.getByRole('link', { name: /^Reprendre\s+Chap\. 7$/ });
    await expect(reprendre).toHaveAttribute('href', /^chapitre\.html\?manga=b2&chapter=c7&source=beta$/);
    await expect(grand.locator('.btn-primary')).toHaveCount(1);
    await expect(grand.getByRole('link', { name: 'Ouvrir la fiche' })).toHaveAttribute('href', 'serie.html?id=b2&source=beta');
    const axe = await bloquantes(page);
    expect(axe.nombre, axe.rapport).toBe(0);
});
