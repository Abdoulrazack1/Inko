// FIC-08 : une source muette, et la série continue ailleurs en un geste. Données simulées.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const liste = (de, a, p) => ({ results: Array.from({ length: a - de + 1 }, (_, i) => ({ id: `${p}${a - i}`, chapter: String(a - i), title: '' })) });
async function preparer(page, { panne = 'fiche' } = {}) {
    const envois = [];
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [['weebcentral', 'Weeb Central'], ['s2', 'Belle Source'], ['s3', 'Courte'], ['s4', 'Muette']].map(([id, name]) => ({ id, name, type: 'manga', capabilities: ['search'] })) }));
    await page.route(/\/extensions\/health/, (r) => r.fulfill({ json: [{ id: 'weebcentral', okAt: '2026-11-30T09:12:00+01:00' }] }));
    await page.route(/\/api\/.*\/mangas\/ref-0(\?|$)/, (r) => (panne === 'fiche' ? r.fulfill({ status: 503, json: { error: 'La source ne répond plus', code: 'SOURCE_INDISPONIBLE' } }) : r.fallback()));
    await page.route(/\/api\/.*\/mangas\/ref-0\/chapters/, (r) => r.fulfill({ status: 503, json: { error: 'La source ne répond plus' } }));
    await page.route(/\/me\/progress(\?|$)/, (r) => r.fulfill({ json: { 'ref-0': { mangaId: 'ref-0', chapterId: 'c42', chapter: '42', page: 3, source: 'weebcentral' }, n2: { mangaId: 'n2', chapterId: 'b42', chapter: '42', page: 3, source: 's2' } } }));
    for (const [s, id, de, a] of [['s2', 'n2', 1, 60], ['s3', 'n3', 1, 30]]) {
        await page.route(new RegExp(`/sources/${s}/mangas/search`), (r) => r.fulfill({ json: { results: [{ id: 'autre', title: 'Le Passeur de lune, l’intégrale' }, { id, title: 'Le Passeur de Lune' }] } }));
        await page.route(new RegExp(`/sources/${s}/mangas/${id}/chapters`), (r) => r.fulfill({ json: liste(de, a, s === 's2' ? 'b' : 'd') }));
        await page.route(new RegExp(`/sources/${s}/mangas/${id}(\\?|$)`), (r) => r.fulfill({ json: { id, title: 'Le Passeur de Lune', description: '', genres: [], authors: [], cover: '' } }));
    }
    await page.route(/\/sources\/s4\//, (r) => r.fulfill({ status: 502, json: { error: 'muette' } }));
    await page.route(/\/me\/migrate/, (r) => { envois.push([new URL(r.request().url()).pathname, r.request().postDataJSON()]); return r.fulfill({ json: { id: 7, chapitresReportes: 41, chapitresAbsents: ['12.5'], signetsPerdus: 0 } }); });
    return envois;
}

for (const [nom, l, h, theme] of [['bureau', 1280, 900, 'dark'], ['téléphone', 390, 844, 'light']]) test(`la source est muette : continuer ailleurs, puis revenir : ${nom}`, async ({ page }) => {
    await page.setViewportSize({ width: l, height: h });
    await figer(page, theme);
    const envois = await preparer(page);
    await page.goto('/serie.html?id=ref-0&source=weebcentral');
    const bloc = page.getByRole('region', { name: 'La lire ailleurs' });
    await expect(bloc.getByRole('listitem')).toHaveCount(2);
    await expect(bloc).toContainText('Dernière réponse le 30 nov.');
    await expect(page.getByRole('heading', { level: 1, name: 'Le Passeur de lune' })).toBeVisible();
    await expect(page.locator('#serieHero')).toContainText('Weeb Central ne répond pas');
    const [belle, courte] = await bloc.getByRole('listitem').all();
    await expect(belle).toContainText('Belle SourceChap. 42 disponible · 60 chapitres');
    await expect(belle.getByRole('link', { name: 'Lire seulement' })).toHaveAttribute('href', /chapitre\.html\?manga=n2&chapter=b42&source=s2/);
    await expect(courte).toContainText('s’arrête au 30, avant ton chap. 42');
    await expect(courte.getByRole('link')).toHaveCount(0);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: `${process.env.INKO_CAPTURE}-${l}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

    await belle.getByRole('button', { name: 'Continuer ici' }).click();
    await page.waitForURL(/serie\.html\?id=n2&source=s2/);
    expect(envois[0][1]).toMatchObject({ de: { source: 'weebcentral', mangaId: 'ref-0' }, vers: { source: 's2', mangaId: 'n2' } });
    expect(envois[0][1].conserver).toContain('progression');
    const bandeau = page.locator('#mh-bandeau');
    await expect(bandeau).toContainText('Série suivie sur Belle Source, avec ta progression. 1 chapitre lu n’y est pas');
    await bandeau.getByRole('button', { name: 'Annuler' }).click();
    await page.waitForURL(/serie\.html\?id=ref-0&source=weebcentral/);
    expect(envois[1][0]).toMatch(/\/me\/migrate\/7\/annuler$/);
});

test('la fiche répond mais pas ses chapitres : les autres sources sont là aussi', async ({ page }) => {
    await figer(page, 'dark');
    await preparer(page, { panne: 'chapitres' });
    await page.goto('/serie.html?id=ref-0&source=weebcentral');
    await expect(page.locator('#apercuChapsList .sec-ligne')).toHaveCount(2);
    await page.locator('.serie-tab[data-tab="chapitres"]').click();
    await expect(page.locator('#chapsList .sec-ligne').first()).toContainText('Belle Source');
});
