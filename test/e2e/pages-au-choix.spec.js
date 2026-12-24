// PAGE-12 (suppression en lot), 13 (adresse), 15 (blocs), 17 (adopter).
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await passerPremierLancement(page, { consentement: true });
});

test('importer : une adresse collée devient un livre, un refus est dit', async ({ page }) => {
    let passe = 0;
    await page.route('**/api/library/import/adresse', (r) => (passe++ ? r.fulfill({ status: 415, json: { error: 'Cette adresse ne mène pas à un livre ni à un manga qu’Inko sache lire.' } })
        : r.fulfill({ body: Buffer.from('%PDF-1.4\n1 0 obj << >> endobj'), headers: { 'X-Nom-Fichier': 'Mon%20livre.pdf', 'Content-Type': 'application/octet-stream' } })));
    await page.goto('/import.html');
    await expect(page.locator('#imLien')).toBeHidden();
    // La page écoute le collage une fois son script lancé : on recolle s'il le faut.
    await expect(async () => {
        await page.evaluate(() => {
            const d = new DataTransfer(); d.setData('text/plain', 'https://exemple.test/x.pdf');
            document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
        });
        await expect(page.locator('#imLien')).toHaveValue('https://exemple.test/x.pdf', { timeout: 500 });
    }).toPass();
    await page.locator('#imLien').press('Enter');
    await expect(page.locator('.im-q-item')).toContainText('Mon livre.pdf');
    await expect(page.locator('.im-q-item')).toContainText('Importé');
    await expect(page.locator('#imList')).toContainText('Mon livre');
    await page.locator('#imLien').fill('https://exemple.test/page');
    await page.locator('#imLien').press('Enter');
    await expect(page.locator('.im-q-item.echec')).toContainText('ne mène pas');
    await page.evaluate(async () => { for (const i of (await API.local.list()).items || []) await API.local.remove(i.id); });
});

test('statistiques : un bloc masqué le reste', async ({ page }) => {
    await page.goto('/stats.html');
    await expect(page.locator('#stPeriode').getByRole('group', { name: 'Période' })).toBeVisible();
    await page.locator('#stBlocs').click();
    await page.getByLabel('Comparer deux périodes').uncheck();
    await page.getByRole('button', { name: 'Terminé', exact: true }).click();
    await expect(page.locator('#stPeriode')).toBeHidden();
    await page.reload();
    await expect(page.locator('.st-cards')).toBeVisible();
    await expect(page.locator('#stPeriode')).toBeHidden();
    await page.locator('#stBlocs').click();
    await page.getByRole('button', { name: 'Tout afficher' }).click();
    await page.getByRole('button', { name: 'Terminé', exact: true }).click();
    await expect(page.locator('#stPeriode')).toBeVisible();
});

test('téléchargements : supprimer plusieurs séries, le filtre limite « Tout choisir »', async ({ page }) => {
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
        let g = ['Alpha', 'Alpage', 'Bêta'].map((t) => ({ mangaId: t, mangaTitle: t, chapters: [{ mangaId: t, chapterId: t + 1, chapterNum: 1, kind: 'novel', source: 'x' }] }));
        window.partis = [];
        Object.assign(window.Downloads, { byManga: async () => structuredClone(g), count: async () => g.length, sizeByManga: async () => g.map((x) => ({ mangaId: x.mangaId, bytes: 1048576 })),
            removeManga: async (id) => { window.partis.push(id); g = g.filter((x) => x.mangaId !== id); }, verifier: null });
    }));
    await page.goto('/downloads.html');
    await expect(page.locator('.dl-group')).toHaveCount(3);
    await expect(page.locator('.dl-coche').first()).toBeHidden();
    await page.locator('#dlChoisir').click();
    await page.locator('#dlCherche').fill('alp');
    await page.locator('#dlLotTout').click();
    await expect(page.locator('#dlLotCompte')).toHaveText('2 séries choisies · 2 Mo');
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    await page.locator('#dlLotSuppr').click();
    await page.getByRole('button', { name: 'Supprimer', exact: true }).last().click();
    await expect(page.locator('.dl-group')).toHaveCount(1);
    expect(await page.evaluate(() => window.partis.sort())).toEqual(['Alpage', 'Alpha']);
});

test('comparer : adopter la source de droite, puis annuler', async ({ page }) => {
    const src = (id, name) => ({ id, name, type: 'manga', capabilities: ['search'] });
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [src('a', 'Une'), src('b', 'Deux')] }));
    await page.route(/\/api\/sources\/(a|b)\//, (r) => {
        const u = r.request().url();
        if (/search/.test(u)) return r.fulfill({ json: { results: [{ id: 'b1', title: 'Ma série', cover: '' }] } });
        if (/pages/.test(u)) return r.fulfill({ json: { pages: [] } });
        if (/chapters/.test(u)) return r.fulfill({ json: { results: [{ id: 'c1', chapter: '1' }] } });
        return r.fulfill({ json: { id: 'a1', title: 'Ma série' } });
    });
    await page.route('**/api/me/favorites*', (r) => r.fulfill({ json: [{ mangaId: 'a1', source: 'a', title: 'Ma série' }] }));
    const envois = [];
    await page.route('**/api/me/migrate**', (r) => { envois.push([new URL(r.request().url()).pathname, r.request().postDataJSON()]); return r.fulfill({ json: { id: 9, chapitresAbsents: ['3'] } }); });
    // Le cas d'un premier lancement : la session arrive après le contenu.
    await page.route(/\/auth\/local/, async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
    await page.goto('/comparer.html?manga=a1&chapter=c1&source=a');
    // Au téléphone, « Adopter cette source » accompagne la source qu'on regarde (UXD-90).
    await page.getByRole('button', { name: /^Deux/ }).click();
    await page.locator('#cmpAdopter').click();
    await page.getByRole('button', { name: 'Adopter', exact: true }).click();
    await expect(page.locator('#mh-bandeau')).toContainText('1 chapitre lu introuvable là-bas');
    expect(envois[0][1]).toMatchObject({ de: { source: 'a', mangaId: 'a1' }, vers: { source: 'b', mangaId: 'b1', titre: 'Ma série' } });
    await expect(page.locator('#cmpAdopter')).toBeHidden();
    await page.locator('.mh-bandeau-action').click();
    await expect(page.locator('#cmpAdopter')).toBeVisible();
    expect(envois[1][0]).toContain('/9/annuler');
});
