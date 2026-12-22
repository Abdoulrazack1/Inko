// SOC-07 : réagir à une planche depuis son menu, et au chapitre une fois lu.
// Le chapitre et ce que répond le foyer sont simulés.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });
const PLANCHE = '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000"><rect width="700" height="1000" fill="#fff"/></svg>';

async function ouvrir(page, p, { foyer = true, visibles = true } = {}) {
    const etat = { miennes: {}, envoyes: [], demandes: [], refuse: false };
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: Array.from({ length: 4 }, (_, i) => ({ url: `https://ici.invalid/${i + 1}.jpg` })) } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'c1', chapter: '1' }, { id: 'c2', chapter: '2' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-re(\?|$)/, (r) => r.fulfill({ json: { id: 'm-re', title: 'Série réactions', tags: [], langs: [], cover: '' } }));
    await page.route(/\.invalid/, (r) => r.fulfill({ body: PLANCHE, contentType: 'image/svg+xml' }));
    await page.route(/\/me\/reactions/, (r) => {
        const q = r.request();
        if (q.method() === 'PUT') {
            if (etat.refuse) return r.fulfill({ status: 500, json: { error: 'Panne' } });
            const c = q.postDataJSON();
            etat.envoyes.push(c);
            if (c.reaction) etat.miennes[c.page] = c.reaction; else delete etat.miennes[c.page];
            return r.fulfill({ json: { ok: true } });
        }
        const u = new URL(q.url()).searchParams;
        etat.demandes.push(Object.fromEntries(u));
        const autres = u.get('fin') === '1' ? [{ page: 0, reaction: 'surprise', membres: ['Alex', 'Lou'] }, { page: 3, reaction: 'larmes', membres: ['Lou'] }] : [];
        return r.fulfill({ json: { foyer, visibles, miennes: etat.miennes, autres: foyer ? autres : [] } });
    });
    await page.goto(`/chapitre.html?manga=m-re&chapter=c1&source=weebcentral&page=${p}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.reader-page-img').first()).toHaveClass(/loaded/);
    return etat;
}
const menuDe = async (page) => {
    await page.locator('.reader-page-img').first().click({ button: 'right', position: { x: 200, y: 200 }, force: true });
    return page.locator('#menuPlanche');
};

test('depuis le menu d’une planche : poser, voir, retirer', async ({ page }) => {
    const etat = await ouvrir(page, 2);
    await expect.poll(() => etat.demandes.length).toBe(1);
    expect(etat.demandes[0]).toEqual({ manga: 'm-re', source: 'weebcentral', chapitre: 'c1', page: '2' });
    await expect(page.locator('#readerReactions')).toHaveCount(0);

    await (await menuDe(page)).getByRole('menuitemradio', { name: 'Émouvant' }).click();
    await expect(page.locator('#menuPlanche')).toHaveCount(0);
    await expect.poll(() => etat.envoyes.length).toBe(1);
    expect(etat.envoyes[0]).toEqual({ mangaId: 'm-re', source: 'weebcentral', chapitre: 'c1', page: 2, reaction: 'larmes', numero: 1 });

    const menu = await menuDe(page);
    await expect(menu.getByRole('menuitemradio', { name: 'Émouvant' })).toHaveAttribute('aria-checked', 'true');
    expect((await bloquantes(page)).rapport).toBe('');
    await menu.getByRole('menuitemradio', { name: 'Émouvant' }).click();
    await expect.poll(() => etat.envoyes.at(-1).reaction).toBe('');
});

test('au bout du chapitre : la mienne, celles du foyer, et retour à la planche', async ({ page }) => {
    const etat = await ouvrir(page, 4);
    const bloc = page.locator('#readerReactions');
    await expect(bloc.getByRole('heading', { name: 'Ce chapitre t’a fait quoi ?' })).toBeVisible();
    await expect(bloc.getByRole('button', { name: /^Surprenant/ })).toContainText('Alex, Lou');
    // Après « À suivre » : continuer reste le premier geste.
    expect(await page.evaluate(() => !!(document.getElementById('readerNextChapter').compareDocumentPosition(document.getElementById('readerReactions')) & 4))).toBe(true);

    const intense = bloc.getByRole('button', { name: 'Intense' });
    await expect(intense).toHaveAttribute('aria-pressed', 'false');
    await intense.click();
    await expect(intense).toHaveAttribute('aria-pressed', 'true');
    await expect(intense).toBeFocused();
    expect(etat.envoyes[0]).toMatchObject({ page: 0, reaction: 'feu' });
    expect((await bloquantes(page)).rapport).toBe('');

    // Refusée par le hub : la tuile revient à ce qui est enregistré.
    etat.refuse = true;
    await bloc.getByRole('button', { name: 'Drôle' }).click();
    await expect(intense).toHaveAttribute('aria-pressed', 'true');

    await bloc.getByRole('button', { name: /^Page 3 Émouvant Lou$/ }).click();
    await expect(page.locator('.page-counter-badge')).toContainText(/3\s*\/\s*4/);
});

test('seul sur le hub ou en lecture privée, rien ne s’affiche ; sans partage, c’est dit', async ({ page }) => {
    const etat = await ouvrir(page, 4, { foyer: false });
    await expect.poll(() => etat.demandes.length).toBeGreaterThan(0);
    await expect((await menuDe(page)).getByRole('menuitem').first()).toBeVisible();
    await expect(page.locator('#menuPlanche [role="menuitemradio"]')).toHaveCount(0);
    await expect(page.locator('#readerReactions')).toHaveCount(0);

    await page.unroute(/\/me\/reactions/);
    await page.route(/\/me\/reactions/, (r) => r.fulfill({ json: { foyer: true, visibles: false, miennes: {}, autres: [] } }));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#readerReactions')).toContainText('le foyer ne voit pas tes réactions');
});

test('la session s’ouvre après l’arrivée au bout du chapitre : la question vient quand même', async ({ page }) => {
    // Une machine lente : la réponse du hub sur le compte tarde, les planches non.
    await page.route(/\/api\/auth\/(local|me)$/, async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
    await ouvrir(page, 4);
    await expect(page.locator('#readerReactions').getByRole('heading', { name: 'Ce chapitre t’a fait quoi ?' })).toBeVisible();
});
