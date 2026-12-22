// UXD-73 : « Reprendre » — la lecture en cours en grand, les suivantes en rangées.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
const IMG = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#2e5b60"/><circle cx="100" cy="80" r="40" fill="#fff"/></svg>')}`;

const boite = (l) => l.boundingBox();
async function reprises(page, noms, sansImage = -1) {
    await passerPremierLancement(page, { consentement: true });
    const progres = Object.fromEntries(noms.map((_, i) => ['ab' + i, { chapterId: 'c' + i, chapter: String(i + 1), page: 4, totalPages: 20, source: 'mangadex', updatedAt: new Date(Date.now() - i * 36e5).toISOString() }]));
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: noms.map((title, i) => ({ mangaId: 'ab' + i, title, source: 'mangadex', status: 'reading', cover: i === sansImage ? '' : IMG })) }));
    await page.route(/\/me\/progress(\?|$)/, (r) => r.fulfill({ json: progres }));
    await page.route(/\/mangas\/ab\d(\?|$)/, (r) => r.fulfill({ json: { id: 'ab1', title: 'Sans image', cover: '' } }));
    return progres;
}

test('au bureau : une grande couverture entière, quatre rangées à sa hauteur', async ({ page }) => {
    await reprises(page, ['Le Passeur de lune et les sept îles du bout du monde', 'Sans image', 'Troisième', 'Quatrième', 'Cinquième', 'Sixième'], 1);
    await page.goto('/accueil.html');
    const une = page.locator('.rep-une'), rangees = page.locator('.rep-ligne');
    await expect(rangees).toHaveCount(4);
    const image = await boite(une.locator('img'));
    expect(Math.round(image.width / image.height * 100)).toBe(67);   // une couverture entière, pas une tranche
    expect((await boite(page.locator('.rep-suite'))).height).toBe((await boite(une)).height);
    await expect(rangees.first().locator('img')).toHaveCount(0);
    expect(await rangees.first().locator('.rep-couv').evaluate((l) => getComputedStyle(l).backgroundImage)).toContain('radial-gradient');
    // Chaque rangée ouvre SA lecture ; le grand bouton ne change jamais de série.
    await expect(page.getByRole('link', { name: 'Reprendre Troisième, Chap. 3 · page 4 / 20' })).toHaveAttribute('href', /ab2/);
    await rangees.nth(1).hover();
    await expect(page.locator('.rep-lire')).toHaveAttribute('href', /ab0/);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    // « Nouveaux chapitres » commence avant le bas de l'écran.
    expect((await boite(une)).y + (await boite(une)).height).toBeLessThan(480);
});

test('au téléphone : le bouton sous le pouce, rien ne déborde', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await reprises(page, ['Le Passeur de lune et les sept îles du bout du monde, édition complète', 'Deuxième']);
    await page.goto('/accueil.html');
    const [bloc, image, lire, plus] = await (async () => {
        await expect(page.locator('.rep-lire')).toBeVisible();
        return Promise.all(['.rep-une', '.rep-une img', '.rep-lire', '.rep-une .df-plus'].map((s) => boite(page.locator(s))));
    })();
    expect(Math.round(bloc.x)).toBe(0);
    expect(Math.round(bloc.width)).toBe(390);
    expect(lire.width).toBeGreaterThan(300);
    expect(lire.height).toBeGreaterThanOrEqual(44);
    expect(lire.y).toBeGreaterThan(image.y + image.height);
    expect(plus.width).toBeGreaterThanOrEqual(44);
    await expect(page.locator('.rep-fiche')).toBeHidden();   // elle est derrière « ⋯ »
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // Le pied de page est une rangée, pas une deuxième page.
    expect((await boite(page.locator('.site-footer'))).height).toBeLessThan(330);
});

test('« Retirer de Reprendre » s’annule, à la date d’origine', async ({ page }) => {
    const progres = await reprises(page, ['Premier', 'Second']);
    const envois = [];
    await page.route(/\/me\/progress\/ab1$/, (r) => {
        const m = r.request().method();
        envois.push([m, m === 'PUT' ? r.request().postDataJSON() : null]);
        if (m === 'DELETE') { envois.avant = progres.ab1; delete progres.ab1; } else progres.ab1 = envois.avant;
        return r.fulfill({ json: { ok: true } });
    });
    await page.goto('/accueil.html');
    await page.locator('.rep-ligne').hover();
    await page.getByRole('button', { name: 'Autres actions pour « Second »' }).click();
    await page.getByRole('menuitem', { name: 'Retirer de « Reprendre »' }).click();
    await expect(page.locator('.rep-ligne')).toHaveCount(0);
    await page.locator('.undo-bar-action').click();
    await expect(page.locator('.rep-ligne')).toHaveCount(1);
    expect(envois.map(([m]) => m)).toEqual(['DELETE', 'PUT']);
    expect(envois[1][1]).toMatchObject({ chapterId: 'c1', chapter: '2', page: 4, totalPages: 20, source: 'mangadex', clientAt: progres.ab1.updatedAt });
});

test('rien de nouveau : une phrase et son geste, pas un rayon vide', async ({ page }) => {
    await reprises(page, ['Premier']);
    await page.goto('/accueil.html');
    const rayon = page.locator('#shelfNew');
    await expect(rayon).toHaveClass(/shelf--rien/);
    expect((await boite(rayon)).height).toBeLessThan(40);
    await expect(rayon.getByRole('button', { name: 'Vérifier maintenant' })).toBeVisible();
});
