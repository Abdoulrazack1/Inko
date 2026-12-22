// BIB-17 : la collection papier, sur la fiche d'une série et sur sa page. Données simulées.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const tome = (numero, plus) => ({ numero, prix: null, preteA: null, preteLe: null, isbn: null, acheteLe: null, ...plus });
async function preparer(page, theme, depart) {
    await figer(page, theme);
    const etat = depart || [], envois = [];
    await page.route(/\/me\/tomes(\/[^/?]+)?(\?|$)/, (r) => {
        const id = (new URL(r.request().url()).pathname.match(/\/me\/tomes\/([^/]+)/) || [])[1];
        if (!id) return r.fulfill({ json: etat.filter((s) => s.tomes.length) });
        let s = etat.find((x) => x.mangaId === id);
        if (!s) etat.push(s = { mangaId: id, source: 'mangadex', title: null, cover: null, total: null, tomes: [] });
        if (r.request().method() === 'PUT') {
            const c = r.request().postDataJSON();
            envois.push(c);
            if (c.title) s.title = c.title;
            if ('total' in c) s.total = c.total;
            s.tomes = s.tomes.filter((t) => !(c.oter || []).includes(t.numero));
            for (const p of c.poser || []) s.tomes = [...s.tomes.filter((t) => t.numero !== p.numero), { ...tome(p.numero), ...s.tomes.find((t) => t.numero === p.numero), ...p }].sort((a, b) => a.numero - b.numero);
        }
        return r.fulfill({ json: s });
    });
    await page.route(/\/sources\/[^/]+\/mangas\/b1(\?|$)/, (r) => r.fulfill({ json: { id: 'b1', title: 'Kaze no Uta', description: '', genres: [], authors: [], cover: '' } }));
    await page.route(/\/mangas\/b1\/chapters/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
    await page.route(/\/anilist\//, (r) => r.fulfill({ json: { items: [], data: {} } }));
    return envois;
}
const debord = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const photo = (page, nom) => process.env.INKO_CAPTURE && page.screenshot({ path: `${process.env.INKO_CAPTURE}-${nom}.png` });

for (const [nom, l, h, theme] of [['bureau', 1280, 900, 'dark'], ['téléphone', 390, 844, 'light']]) test(`sur la fiche : ranger, voir ce qui manque, prêter : ${nom}`, async ({ page }) => {
    await page.setViewportSize({ width: l, height: h });
    const envois = await preparer(page, theme);
    await page.goto('/serie.html?id=b1&source=mangadex');
    const bloc = page.locator('#tomesBlock');
    await bloc.getByRole('button', { name: 'J’ai des tomes' }).click();
    const fen = page.getByRole('dialog', { name: 'Mes tomes' });
    await fen.getByLabel('Au tome').fill('4');
    await fen.getByLabel('Prix de chacun').fill('6.95');
    await fen.getByLabel('Tomes parus').fill('9');
    await photo(page, `ajout-${l}`);
    await fen.getByRole('button', { name: 'Ajouter' }).click();
    await expect(bloc.locator('.tome-resume')).toHaveText('4 sur 9 tomes · manquent 5–9');
    expect(envois[0].poser).toEqual([1, 2, 3, 4].map((numero) => ({ numero, prix: 6.95 })));

    // Un dos vide se touche, et le tome est rangé.
    await bloc.getByRole('button', { name: 'Tome 7 : manquant' }).click();
    await expect(bloc.locator('.tome-resume')).toHaveText('5 sur 9 tomes · manquent 5, 6, 8, 9');
    await expect(bloc.getByRole('button', { name: 'Tome 7 : dans ta collection' })).toBeFocused();

    await bloc.getByRole('button', { name: 'Tome 3 : dans ta collection' }).click();
    const fiche = page.getByRole('dialog', { name: 'Tome 3' });
    await expect(fiche.getByLabel('Prix payé')).toHaveValue('6.95');
    await expect(fiche.getByLabel('Prêté le')).toBeDisabled();
    await fiche.getByLabel('Prêté à').fill('Léa');
    await expect(fiche.getByLabel('Prêté le')).not.toHaveValue('');
    await fiche.getByLabel('ISBN').fill('978-2-7234-8852-6');
    await fiche.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(fiche.getByLabel('ISBN')).toHaveAttribute('aria-invalid', 'true');
    await fiche.getByLabel('ISBN').fill('978-2-7234-8852-5');
    await photo(page, `fiche-${l}`);
    await fiche.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(bloc.getByRole('button', { name: 'Tome 3 : prêté à Léa' })).toBeVisible();
    if (process.env.INKO_CAPTURE) { await bloc.scrollIntoViewIfNeeded(); await page.waitForTimeout(3200); await photo(page, `serie-${l}`); }
    expect(await debord(page)).toBeLessThanOrEqual(0);
});

const COLLECTION = () => [
    { mangaId: 'ref-0', source: 'weebcentral', title: 'Atelier Yoru', cover: '', total: 6, tomes: [1, 2, 3, 4, 5, 6].map((n) => tome(n, { prix: 7.2 })) },
    { mangaId: 'b1', source: 'mangadex', title: 'Kaze no Uta', cover: '', total: 24, tomes: [1, 2, 3, 5, 6, 7, 8, 12].map((n) => tome(n, n === 5 ? { preteA: 'Léa', preteLe: '2026-11-02', isbn: '9782723488525' } : { prix: 6.95 })) },
];
for (const [nom, l, h, theme] of [['bureau', 1280, 900, 'light'], ['téléphone', 390, 844, 'dark']]) test(`la page : chiffres, prêts, et le livre qu’on a déjà : ${nom}`, async ({ page }) => {
    await page.setViewportSize({ width: l, height: h });
    const envois = await preparer(page, theme, COLLECTION());
    await page.goto('/tomes.html');
    await expect(page.locator('#cpResume')).toHaveText(/14 tomes · 2 séries · 91,85\s€/);
    await expect(page.locator('.cp-serie')).toHaveCount(2);
    await page.waitForTimeout(200);
    await photo(page, `page-${l}`);
    expect(await debord(page)).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'À compléter 1' }).click();
    await expect(page.locator('.cp-titre')).toHaveText(['Kaze no Uta']);

    // En magasin, devant un rayon : ce livre, l'ai-je déjà ?
    await page.getByRole('button', { name: 'Ajouter un tome' }).first().click();
    const fen = page.getByRole('dialog', { name: 'Ajouter un tome' });
    await fen.getByLabel('ISBN').fill('9782723488525');
    await expect(fen.getByRole('status')).toHaveText('Tu l’as déjà : Kaze no Uta, tome 5, prêté à Léa.');
    await photo(page, `ajouter-${l}`);
    await fen.getByLabel('ISBN').fill('2723488527');
    await expect(fen.getByRole('status')).toBeVisible();
    await fen.getByLabel('ISBN').fill('0-8044-2957-X');
    await expect(fen.getByRole('status')).toBeHidden();
    await fen.getByLabel('Série').fill('kaze');
    await page.keyboard.press('Enter');
    await expect(fen.getByLabel('Numéro du tome')).toHaveValue('4');
    await fen.getByRole('button', { name: 'Ajouter' }).click();
    await expect.poll(() => envois.length).toBe(1);
    expect(envois[0].poser).toEqual([{ numero: 4, isbn: '9780804429573' }]);
    await fen.getByRole('button', { name: 'Fermer' }).click();

    await page.getByRole('button', { name: 'Prêtés 1' }).click();
    await expect(page.locator('.cp-pret')).toContainText('Léa, depuis le');
    await photo(page, `prets-${l}`);
    await page.getByRole('button', { name: 'Rendu : Kaze no Uta, tome 5' }).click();
    await expect(page.locator('.cp-serie')).toHaveCount(2);
    await page.getByRole('button', { name: 'Annuler' }).click();
    await expect(page.getByRole('button', { name: 'Prêtés 1' })).toBeVisible();
});

test('le code-barres se lit à la caméra ; sans elle, on dit quoi faire', async ({ page }) => {
    await preparer(page, 'dark', COLLECTION());
    await page.goto('/tomes.html');
    await page.evaluate(() => { delete window.BarcodeDetector; });
    await page.getByRole('button', { name: 'Ajouter un tome' }).first().click();
    const fen = page.getByRole('dialog', { name: 'Ajouter un tome' });
    await fen.getByRole('button', { name: 'Caméra' }).click();
    await expect(page.locator('#mh-toasts')).toContainText('Tape les chiffres écrits dessous');
    await page.evaluate(() => {
        window.BarcodeDetector = class { static async getSupportedFormats() { return ['ean_13']; } async detect() { return [{ rawValue: '3760000000000' }, { rawValue: '9782723488525' }]; } };
        const flux = document.createElement('canvas').captureStream();
        window.fluxDeTest = flux;
        navigator.mediaDevices.getUserMedia = async () => flux;
    });
    await fen.getByRole('button', { name: 'Caméra' }).click();
    await expect(fen.getByLabel('ISBN')).toHaveValue('9782723488525');
    await expect(fen.getByRole('status')).toContainText('tome 5');
    expect(await page.evaluate(() => window.fluxDeTest.getTracks().every((t) => t.readyState === 'ended'))).toBe(true);
});

test('collection vide : une phrase et un geste', async ({ page }) => {
    await preparer(page, 'light', []);
    await page.goto('/tomes.html');
    await expect(page.locator('#cpListe')).toContainText('Aucun tome dans ta collection');
    await expect(page.locator('#cpAjouter')).toBeHidden();
    await expect(page.locator('nav.mh-ariane')).toContainText('Collection papier');
});
