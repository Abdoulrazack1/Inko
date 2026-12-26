// BIB-15 : relier des séries, les ranger, et savoir laquelle vient ensuite. Sources et AniList simulés.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const noeud = (relationType, id, romaji, year) => ({ relationType, node: { id, type: 'MANGA', format: 'MANGA', isAdult: false, siteUrl: `https://anilist.co/manga/${id}`,
    title: { romaji, english: null }, startDate: { year }, coverImage: { large: null } } });

async function preparer(page, theme) {
    await figer(page, theme);
    const favs = [['k1', 'Kaze no Uta', 'completed'], ['k2', 'Kaze : le retour', 'reading'], ['k3', 'Kaze : la fin', 'planned'], ['y', 'Atelier Yoru', 'reading']]
        .map(([mangaId, title, status]) => ({ mangaId, title, status, source: 'mangadex', cover: '', etiquettes: [], saga: null, sagaRang: null }));
    const envois = [];
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: favs }));
    await page.route(/\/me\/sagas$/, (r) => {
        const c = r.request().postDataJSON();
        envois.push(c);
        for (const f of favs) if ([c.nom, c.ancien].includes(f.saga)) { f.saga = null; f.sagaRang = null; }
        c.series.forEach((id, i) => Object.assign(favs.find((f) => f.mangaId === id), { saga: c.nom, sagaRang: i + 1 }));
        return r.fulfill({ json: { ok: true, nom: c.nom, count: c.series.length } });
    });
    await page.route(/\/sources\/[^/]+\/mangas\/k\d(\?|$)/, (r) => { const id = r.request().url().match(/k\d/)[0]; return r.fulfill({ json: { id, title: favs.find((f) => f.mangaId === id).title, description: '', genres: [], authors: [], cover: '' } }); });
    await page.route(/\/mangas\/k\d\/chapters/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
    await page.route(/\/anilist\/similar/, (r) => r.fulfill({ json: { items: [] } }));
    await page.route(/\/me\/anilist-links$/, (r) => r.fulfill({ json: r.request().method() === 'GET' ? {} : { ok: true } }));
    await page.route(/\/anilist\/public\/recherche/, (r) => r.fulfill({ json: { data: { Page: { media: [{ id: 1, title: { romaji: 'Kaze : le retour' }, synonyms: [] }] } } } }));
    await page.route(/\/anilist\/public\/note/, (r) => r.fulfill({ json: { data: { Media: null } } }));
    await page.route(/\/anilist\/public\/relations/, (r) => r.fulfill({ json: { data: { Media: { id: 1, relations: { edges: [noeud('SEQUEL', 3, 'Kaze : la fin', 2020), noeud('PREQUEL', 2, 'Kaze no Uta', 2010)] } } } } }));
    return envois;
}
const debord = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

for (const [nom, l, h, theme] of [['bureau', 1280, 900, 'dark'], ['téléphone', 390, 844, 'light']]) test(`les suites déjà suivies deviennent une saga, dans l’ordre : ${nom}`, async ({ page }) => {
    await page.setViewportSize({ width: l, height: h });
    const envois = await preparer(page, theme);
    await page.goto('/serie.html?id=k2&source=mangadex');
    await page.getByRole('button', { name: 'En faire une saga' }).click();
    const fen = page.getByRole('dialog', { name: 'Créer une saga' });
    await expect(fen.locator('#sagaNom')).toHaveValue('Kaze');
    await expect(fen.locator('.df-titre')).toHaveText(['Kaze no Uta', 'Kaze : le retour', 'Kaze : la fin']);
    await fen.locator('#sagaCherche').fill('yoru');
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: `${process.env.INKO_CAPTURE}-f-${l}.png` });
    await page.keyboard.press('Enter');
    await expect(fen.locator('.df-titre')).toHaveCount(4);
    await fen.getByRole('button', { name: 'Retirer Atelier Yoru de la saga' }).click();
    await fen.locator('.df-poignee').nth(2).focus();
    await page.keyboard.press('ArrowUp');
    await expect(fen.locator('.df-titre').nth(1)).toHaveText('Kaze : la fin');
    await page.keyboard.press('ArrowDown');
    await fen.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(fen).toBeHidden();
    expect(envois).toEqual([{ nom: 'Kaze', series: ['k1', 'k2', 'k3'] }]);
    const bloc = page.locator('#sagaBlock');
    await expect(bloc.locator('.saga-suite')).toHaveText('Ensuite, lis Kaze : la fin.');
    await expect(bloc.locator('[aria-current]')).toContainText('Kaze : le retour');
    await expect(page.getByRole('button', { name: 'En faire une saga' })).toHaveCount(0);
    if (process.env.INKO_CAPTURE) { await bloc.scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.INKO_CAPTURE}-s-${l}.png` }); }
    expect(await debord(page)).toBeLessThanOrEqual(0);

    // La bibliothèque la montre d'un bloc, dans cet ordre.
    await page.goto('/bibliotheque.html');
    await expect(page.locator('.lib2-title')).toHaveCount(4);
    await page.evaluate(() => { const s = document.getElementById('libGroup'); s.value = 'saga'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    await expect(page.locator('.lib-groupe-nom')).toHaveText(['Kaze', 'Hors saga']);
    await expect(page.locator('.lib2-title')).toHaveText(['Kaze no Uta', 'Kaze : le retour', 'Kaze : la fin', 'Atelier Yoru']);
});

test('au dernier chapitre, le lecteur nomme la suite de la saga', async ({ page }) => {
    await figer(page, 'dark');
    const fav = (mangaId, title, sagaRang) => ({ mangaId, title, source: 'weebcentral', status: 'reading', cover: '', saga: 'Lune', sagaRang });
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [fav('ref-0', 'Le Passeur de lune', 1), fav('ref-1', 'Kaze no Uta', 2)] }));
    // Une session lente à s'ouvrir ne doit pas faire oublier la suite.
    await page.route(/\/auth\/(?:local|me)$/, async (r) => { await new Promise((ok) => { setTimeout(ok, 1500); }); return r.continue(); });
    await page.goto('/chapitre.html?manga=ref-0&chapter=c12&source=weebcentral&page=1');
    const fin = page.locator('#readerNextChapter .fin-carte');
    await expect(fin.locator('.fin-quand')).toHaveText('Ensuite dans Lune');
    await expect(fin.locator('.fin-titre')).toHaveText('Kaze no Uta');
    await expect(fin.locator('a')).toHaveAttribute('href', 'serie.html?id=ref-1&source=weebcentral');
});
