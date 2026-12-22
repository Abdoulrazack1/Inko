// ING-02 : les parcours essentiels, bout à bout, avec le vrai serveur et la vraie base.
// Lire, reprendre, sauvegarder, retirer, restaurer, mettre à jour.
// Seule la source distante est simulée : un site tiers qui hoquette ne doit pas
// faire rougir ce test, qui éprouve Inko et non le site.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const ID = 'parcours-essentiel-e2e';
const SOURCE = 'mangadex';
const CHAPITRES = ['3', '2', '1'].map((n) => ({ id: `pe-c${n}`, chapter: n, title: `Chapitre ${n}`, date: '2026-12-01' }));
const planche = (n) => `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000"><rect width="700" height="1000" fill="#eee"/><text x="350" y="500" font-size="120" text-anchor="middle">${n}</text></svg>`;

async function simulerSource(page) {
    await page.route(new RegExp(`/sources/[^/]+/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: {
        id: ID, title: 'Parcours essentiel', description: 'Une série de test.', genres: [], authors: [], cover: '', status: 'ongoing',
    } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: CHAPITRES, total: CHAPITRES.length } }));
    await page.route(/\/chapters\/pe-c\d\/pages/, (r) => r.fulfill({ json: {
        pages: [1, 2, 3, 4, 5].map((n) => ({ url: `https://planches.invalid/${n}.svg` })),
    } }));
    await page.route(/planches\.invalid/, (r) => r.fulfill({ body: planche(r.request().url().match(/(\d)\.svg/)[1]), contentType: 'image/svg+xml' }));
}

const surServeur = (page) => page.evaluate(async (id) => {
    const favoris = await window.API.me.favorites();
    const progression = await window.API.me.progress();
    return {
        favori: (Array.isArray(favoris) ? favoris : favoris.results || []).some((f) => (f.manga_id || f.mangaId || f.id) === id),
        progression: progression[id] || null,
    };
}, ID);

test('lire, reprendre, sauvegarder, retirer, restaurer, mettre à jour', async ({ page }) => {
    test.setTimeout(150000);
    page.setDefaultTimeout(15000);
    await passerPremierLancement(page, { consentement: true });
    await simulerSource(page);

    try {
        // 1. Ajouter à la bibliothèque depuis la fiche.
        await page.goto(`/serie.html?id=${ID}&source=${SOURCE}`);
        await page.locator('#btnFavorite').click();
        await expect.poll(async () => (await surServeur(page)).favori).toBe(true);

        // 2. Lire : le chapitre 2 jusqu’à la troisième planche, en mode page.
        await page.goto(`/chapitre.html?manga=${ID}&chapter=pe-c2&source=${SOURCE}&page=1`);
        await page.locator('[data-mode="page"]').first().evaluate((b) => b.click());
        await expect(page.locator('.reader-page-img.loaded').first()).toBeVisible();
        // Deux planches plus loin, dans le sens de lecture (le sens des flèches dépend du réglage).
        await page.evaluate(() => { window.navStep(1); window.navStep(1); });
        await expect.poll(async () => {
            const p = (await surServeur(page)).progression;
            return p ? `${p.chapterId || p.chapter_id}:${p.page}` : null;
        }, { timeout: 20000 }).toBe('pe-c2:3');

        // 3. Reprendre : la fiche propose le chapitre 2, et y ramène à la bonne planche.
        await page.goto(`/serie.html?id=${ID}&source=${SOURCE}`);
        const reprise = page.locator('#btnResume');
        await expect(reprise).toContainText('2');
        await reprise.click();
        await expect(page).toHaveURL(/chapter=pe-c2/);
        await expect(page.locator('.page-counter-badge').first()).toContainText('Page 3 / 5');

        // 4. Sauvegarder : l’export emporte la série et sa progression.
        await page.goto('/parametres.html#donnees');
        await page.waitForFunction(() => window.API && window.API.me);
        const [telechargement] = await Promise.all([
            page.waitForEvent('download'),
            page.locator('#btnExport').click(),
        ]);
        expect(telechargement.suggestedFilename()).toMatch(/^inko-export-\d{4}-\d{2}-\d{2}\.json$/);
        const chemin = await telechargement.path();
        const texte = fs.readFileSync(chemin, 'utf8');
        expect(texte).toContain(ID);
        expect(texte).toContain('pe-c2');

        // 5. Retirer, depuis la fiche, avec confirmation.
        await page.goto(`/serie.html?id=${ID}&source=${SOURCE}`);
        await page.locator('#btnFavorite').click();
        await page.locator('#btnUnfav').click();
        await page.getByRole('button', { name: 'Retirer', exact: true }).click();
        await expect.poll(async () => (await surServeur(page)).favori).toBe(false);
        // La progression reste, comme la confirmation le promet.
        expect((await surServeur(page)).progression).not.toBe(null);
        // Sans progression non plus, pour que la restauration la rapporte vraiment.
        await page.evaluate(async (id) => { await window.API.me.clearHistory(); return id; }, ID);
        await expect.poll(async () => (await surServeur(page)).progression).toBe(null);

        // 6. Restaurer la sauvegarde : la série et la planche reviennent.
        await page.goto('/parametres.html#donnees');
        await page.waitForFunction(() => window.API && window.API.me);
        await page.locator('#importFile').setInputFiles(chemin);
        await expect(page.locator('.toast').filter({ hasText: 'Import' }).first()).toBeVisible();
        const apres = await surServeur(page);
        expect(apres.favori).toBe(true);
        expect(apres.progression && `${apres.progression.chapterId || apres.progression.chapter_id}:${apres.progression.page}`).toBe('pe-c2:3');

        // 7. Mettre à jour une extension : la page Sources la propose, l’installe, puis se dit à jour.
        let installe = false;
        let demande = null;
        await page.route(/\/api\/extensions\/updates/, (r) => r.fulfill({ json: installe
            ? { source: 'github', installed: [{ id: SOURCE, name: 'MangaDex', current: '9.9.9', latest: '9.9.9', hasUpdate: false }], available: [] }
            : { source: 'github', installed: [{ id: SOURCE, name: 'MangaDex', current: '9.9.8', latest: '9.9.9', hasUpdate: true,
                empreinte: 'a'.repeat(64), notes: [{ version: '9.9.9', notes: ['Planches plus nettes'] }] }], available: [] } }));
        await page.route(/\/api\/extensions\/update$/, (r) => {
            demande = r.request().postDataJSON();
            installe = true;
            r.fulfill({ json: { updated: [SOURCE], failed: [], verifiees: { [SOURCE]: true } } });
        });
        await page.goto('/sources.html');
        const carte = page.locator('.source-card', { hasText: 'v9.9.8' });
        await expect(carte).toContainText('Ce qui change');
        await carte.getByRole('button', { name: 'Mettre à jour' }).click();
        await expect.poll(() => demande).toEqual({ ids: [SOURCE] });
        await expect(page.getByText(/Toutes les extensions sont à jour/)).toBeVisible();
    } finally {
        // Rien ne reste dans la base de test.
        await page.evaluate(async (id) => {
            try { await window.API.me.removeFavorite(id); } catch (e) { /* déjà retirée */ }
            try { await window.API.me.clearHistory(); } catch (e) { /* rien à effacer */ }
        }, ID).catch(() => {});
    }
});
