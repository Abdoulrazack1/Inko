'use strict';
// FMT-09 : trouver la fiche d'un livre importé. Services et hub simulés, rien n'est écrit.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AAQwxwFgAt8gX7u8mFzQAAAABJRU5ErkJggg==', 'base64');
const VIGNETTE = 'data:image/png;base64,' + PNG.toString('base64');
const fichier = (id, title, type, o = {}) => ({ id, title, type, size: 1572864, cover: null, createdAt: `2026-11-1${id}T10:00:00Z`, meta: {}, ...o });
const FICHIERS = [fichier(1, 'monte_cristo.epub', 'epub'), fichier(2, 'Berserk T. 1', 'cbz', { cover: VIGNETTE, meta: { auteurs: ['Miura'] } }), fichier(3, 'Berserk T. 2', 'cbz')];
const fiche = (o) => ({ titres: [], auteurs: [], genres: [], resume: '', couverture: null, site: 'https://anilist.co/manga/1', annee: null, complete: true, ...o });
const BERSERK = fiche({ id: '30002', service: 'anilist', source: 'AniList', titre: 'Berserk', auteurs: ['Kentarou Miura'], genres: ['Action', 'Fantasy'], annee: 1989, resume: 'Guts & Griffith.', couverture: 'https://s4.anilist.co/b.jpg' });

async function ouvrir(page, propositions, surEcriture = () => {}) {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/library\/local(\?|$)/, (r) => r.fulfill({ json: { items: FICHIERS, quota: null } }));
    await page.route(/\/api\/library\/local\/\d+$/, (r) => { surEcriture(Number(r.request().url().split('/').pop()), r.request().postDataJSON()); return r.fulfill({ json: {} }); });
    await page.route(/\/api\/fiche\/propositions\?/, propositions);
    await page.route(/\/api\/fiche\/couvertures/, (r) => r.fulfill({ json: { couvertures: [{ tome: '1', langue: 'ja', url: 'https://uploads.mangadex.org/1.jpg', vignette: 'https://uploads.mangadex.org/1.512.jpg' }], site: null } }));
    await page.route(/\/api\/img\?/, (r) => r.fulfill({ body: PNG, contentType: 'image/png' }));
    await page.goto('/import.html');
}
async function fichePour(page, nom) {
    await page.locator('.im-item', { hasText: nom }).getByRole('button', { name: /Plus|Autres/ }).click();
    await page.getByRole('menuitem', { name: /Fiche/ }).click();
    return page.getByRole('dialog', { name: 'Fiche du fichier' });
}

for (const [nom, width, height] of /** @type {[string, number, number][]} */ ([['bureau', 1280, 900], ['téléphone', 390, 844]])) {
    test(`ce qui manque est rempli, ce qui est écrit reste, et les autres tomes suivent : ${nom}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        const ecrits = new Map();
        await ouvrir(page, (r) => r.fulfill({ json: { propositions: [BERSERK, fiche({ id: '2', service: 'anilist', source: 'AniList', titre: 'Autre <b>œuvre</b>' })], muets: ['Open Library'] } }), (id, c) => ecrits.set(id, c));
        await page.getByRole('link', { name: 'Berserk', exact: true }).click();
        const f = await fichePour(page, 'Tome 1');
        await f.getByRole('button', { name: 'Trouver la fiche' }).click();
        const d = page.getByRole('dialog', { name: 'Trouver la fiche' });
        await expect(d.getByRole('searchbox')).toHaveValue('Berserk');
        await expect(d.locator('.fp-titre')).toHaveText(['Berserk', 'Autre <b>œuvre</b>']);
        await expect(d.getByText('Sans réponse pour l’instant : Open Library')).toBeVisible();
        expect(await d.locator('.mh-feuille-corps').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
        await d.getByRole('button', { name: /Berserk/ }).first().click();
        await expect(d).toBeHidden();

        await expect(f.getByLabel('Titre', { exact: true })).toHaveValue('Berserk T. 1');
        await expect(f.getByLabel('Série', { exact: true })).toHaveValue('Berserk');
        await expect(f.getByLabel('Genres', { exact: true })).toHaveValue('Action, Fantasy');
        await expect(f.getByLabel('Année', { exact: true })).toHaveValue('1989');
        // L'auteur était déjà écrit : proposé, pas imposé.
        await expect(f.getByLabel('Auteurs', { exact: true })).toHaveValue('Miura');
        const auteurs = f.locator('[data-champ="auteurs"]');
        await expect(auteurs).toContainText('Trouvé : Kentarou Miura');
        await auteurs.getByRole('button', { name: 'Utiliser' }).click();
        await expect(f.getByLabel('Auteurs', { exact: true })).toHaveValue('Kentarou Miura');
        await expect(auteurs).toContainText('Avant : Miura');
        // La couverture du fichier reste choisie, l'autre est à côté.
        await expect(f.getByRole('button', { name: 'Actuelle' })).toHaveAttribute('aria-pressed', 'true');
        await f.getByRole('button', { name: 'Trouvée' }).click();
        await expect(f.getByRole('button', { name: 'Trouvée' })).toBeFocused();
        expect(await f.locator('.mh-feuille-corps').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
        expect(ecrits.size, 'rien n’est enregistré avant de le demander').toBe(0);

        await f.getByRole('switch', { name: /Remplir aussi l’autre tome/ }).check();
        await f.getByRole('button', { name: 'Enregistrer' }).click();
        await expect(page.getByText('Fiche enregistrée pour 2 tomes')).toBeVisible();
        expect(ecrits.get(2)).toMatchObject({ title: 'Berserk T. 1', meta: { serie: 'Berserk', annee: 1989, auteurs: ['Kentarou Miura'] } });
        expect(ecrits.get(2).cover).toMatch(/^data:image\/webp/);
        expect(ecrits.get(3)).toEqual({ meta: { tome: '2', serie: 'Berserk', auteurs: ['Kentarou Miura'], genres: ['Action', 'Fantasy'], annee: 1989, resume: 'Guts & Griffith.' } });
    });
}

test('un livre : son titre est nettoyé, le détail complète la fiche, Échap ne ferme que la recherche', async ({ page }) => {
    const demandes = [];
    await page.route(/\/api\/fiche\/propositions\/detail/, (r) => { demandes.push(new URL(r.request().url()).search); return r.fulfill({ json: { fiche: { id: 'OL1W', resume: 'Edmond Dantès.', complete: true } } }); });
    await ouvrir(page, (r) => { demandes.push(new URL(r.request().url()).search); return r.fulfill({ json: { muets: [], propositions: [fiche({ id: 'OL1W', service: 'openlibrary', source: 'Open Library', titre: 'Le Comte de Monte-Cristo', auteurs: ['Alexandre Dumas'], complete: false })] } }); });
    const f = await fichePour(page, 'monte_cristo');
    await f.getByRole('button', { name: 'Trouver la fiche' }).click();
    const d = page.getByRole('dialog', { name: 'Trouver la fiche' });
    await expect(d.getByRole('searchbox')).toHaveValue('monte cristo');
    await expect(d.getByRole('searchbox')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(d).toBeHidden();
    await expect(f).toBeVisible();
    await f.getByRole('button', { name: 'Trouver la fiche' }).click();
    await d.getByRole('button', { name: /Monte-Cristo/ }).click();
    await expect(f.getByLabel('Résumé', { exact: true })).toHaveValue('Edmond Dantès.');
    await expect(f.getByLabel('Auteurs', { exact: true })).toHaveValue('Alexandre Dumas');
    await expect(f.locator('[data-champ="title"]')).toContainText('Trouvé : Le Comte de Monte-Cristo');
    expect(demandes).toContain('?titre=monte%20cristo&livre=1');
    expect(demandes).toContain('?service=openlibrary&id=OL1W');
});

test('rien trouvé, ou les services muets : c’est dit, et on peut réessayer', async ({ page }) => {
    let panne = true;
    await ouvrir(page, (r) => (panne ? r.fulfill({ status: 502, json: { error: 'Aucun des trois services ne répond pour le moment.', code: 'FICHES_INDISPONIBLES' } }) : r.fulfill({ json: { propositions: [], muets: [] } })));
    const f = await fichePour(page, 'monte_cristo');
    await f.getByRole('button', { name: 'Trouver la fiche' }).click();
    const d = page.getByRole('dialog', { name: 'Trouver la fiche' });
    await expect(d.getByRole('alert')).toBeVisible();
    panne = false;
    await d.getByRole('button', { name: /Réessayer/ }).click();
    await expect(d.getByRole('heading', { name: 'Aucune fiche à ce titre' })).toBeVisible();
});
