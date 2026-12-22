// UXD-83 : une carte du catalogue tient en deux lignes, et ne coupe jamais un statut.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const SERIES = [
    { title: 'Un', author: 'KANESHIRO Munayuki, NOMURA Yuusuke, et toute une équipe', status: 'completed', year: 2021 },
    { title: 'Un titre bien trop long pour tenir sur la largeur d’une seule couverture', author: 'ODA Eiichiro', status: 'ongoing', year: 1997 },
    { title: 'Sans rien' },
    { title: 'Kaze', author: 'Yoru', status: 'hiatus', year: 2020 },
].map((m, i) => ({ ...m, id: 'c' + i, cover: `https://couvertures.invalid/${i}.jpg` }));

async function ouvrir(page, largeur, prefs = {}) {
    await page.setViewportSize({ width: largeur, height: 844 });
    await figer(page, 'light');
    await page.addInitScript((p) => localStorage.setItem('mh_prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('mh_prefs') || '{}'), ...p })), prefs);
    let laisser; const attente = new Promise((r) => { laisser = r; });
    await page.route(/\/api\/.*mangas\/(popular|search|latest)/, async (r) => { await attente; await r.fulfill({ json: { results: SERIES, total: 4, hasMore: false } }); });
    await page.goto('/catalogue.html');
    const squelette = page.locator('#resultsGrid .mh-sq').first();
    await expect(squelette).toBeVisible();
    const reservee = (await squelette.boundingBox()).height;
    laisser();
    await expect(page.locator('#resultsGrid .manga-card:not(.mh-sq)')).toHaveCount(4);
    return reservee;
}
const carte = (page, i) => page.locator('#resultsGrid .manga-card').nth(i);
const boite = (l) => l.boundingBox();

for (const largeur of [1280, 390]) test(`deux lignes, le statut entier, rien ne se recouvre (${largeur} px)`, async ({ page }) => {
    const reservee = await ouvrir(page, largeur);
    // Les cartes arrivent à la taille que le squelette avait gardée.
    for (const i of [0, 1, 2, 3]) expect(Math.abs((await boite(carte(page, i))).height - reservee), 'carte ' + i).toBeLessThan(1.5);
    // Un nom interminable se coupe ; « Terminé » jamais.
    const statut = carte(page, 0).locator('.mc-status');
    await expect(statut).toHaveText('Terminé');
    const s = await boite(statut), c = await boite(carte(page, 0));
    expect(s.x + s.width).toBeLessThanOrEqual(c.x + c.width + 0.5);
    expect(await carte(page, 0).locator('.mc-qui').evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
    // « En cours » est le cas courant : dit, pas écrit.
    await expect(carte(page, 1).locator('.manga-card-meta')).toContainText('En cours');
    await expect(carte(page, 1).locator('.mc-status')).toHaveCount(0);
    // Le cœur est au bout du titre, sans le toucher.
    const t = await boite(carte(page, 1).locator('.manga-card-title')), f = await boite(carte(page, 1).locator('.card-fav-btn'));
    expect(t.x + t.width).toBeLessThanOrEqual(f.x + 0.5);
    expect(Math.abs(f.y - t.y)).toBeLessThan(3);
});

test('en densité « compact », il reste le titre et le cœur', async ({ page }) => {
    await ouvrir(page, 1280, { densite: 'compact' });
    await expect(carte(page, 0).locator('.manga-card-title')).toBeVisible();
    await expect(carte(page, 0).locator('.manga-card-meta')).toBeHidden();
    await expect(carte(page, 0).locator('.card-list-btn')).toBeHidden();
});

test('au survol, le « + » ajoute à une liste sans pousser le titre', async ({ page }) => {
    await ouvrir(page, 1280);
    const avant = await boite(carte(page, 1).locator('.manga-card-title'));
    await carte(page, 1).hover();
    const plus = carte(page, 1).locator('.card-list-btn');
    await expect(plus).toHaveCSS('opacity', '1');
    expect((await boite(carte(page, 1).locator('.manga-card-title'))).width).toBe(avant.width);
    await plus.click();
    await expect(page.getByRole('dialog').or(page.getByRole('menu')).first()).toBeVisible();
});
