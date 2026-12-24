// BIB-16 : les chapitres rangés par tomes, quand la source les donne.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

async function preparer(page, theme, n, parVolume, lus) {
    await figer(page, theme);
    const results = Array.from({ length: n }, (_, i) => n - i).map((c) => ({ id: 'v' + c, chapter: String(c), title: 'Titre ' + c, lang: 'fr', pages: 20, publishedAt: '2026-01-01', volume: c > n - 2 ? null : String(Math.ceil(c / parVolume)) }));
    await page.route(/\/sources\/[^/]+\/mangas\/t1(\?|$)/, (r) => r.fulfill({ json: { id: 't1', title: 'Kaze no Uta', description: '', genres: [], authors: [], cover: '' } }));
    await page.route(/\/mangas\/t1\/chapters/, (r) => r.fulfill({ json: { results, total: n } }));
    await page.route(/\/me\/read-chapters(\?|\/|$)/, (r) => r.fulfill({ json: r.request().method() === 'GET' ? { t1: lus.map((c) => ({ chapterId: 'v' + c, chapter: c })) } : { ok: true } }));
    await page.route(/\/me\/tomes\/t1$/, (r) => r.fulfill({ json: { mangaId: 't1', total: null, tomes: [{ numero: 2 }] } }));
    await page.goto('/serie.html?id=t1&source=mangadex');
    await page.locator('[data-tab="chapitres"]').click();
}
const tete = (page, nom) => page.getByRole('button', { name: nom, exact: false }).and(page.locator('[data-tome]'));

for (const [nom, l, h, theme] of [['bureau', 1280, 900, 'dark'], ['téléphone', 390, 844, 'light']]) test(`par tomes, le tome fini replié : ${nom}`, async ({ page }) => {
    await page.setViewportSize({ width: l, height: h });
    await preparer(page, theme, 20, 6, [1, 2, 3, 4, 5, 6, 7, 8]);
    await expect(page.locator('.chap-tome b')).toHaveText(['Pas encore en tome', 'Tome 3', 'Tome 2', 'Tome 1']);
    await expect(tete(page, 'Tome 1')).toHaveAttribute('aria-expanded', 'false');
    await expect(tete(page, 'Tome 2')).toContainText('2 sur 6 lus');
    await expect(tete(page, 'Tome 2')).toContainText('Sur ton étagère');
    await expect(page.locator('.chapter-row')).toHaveCount(14);
    if (process.env.INKO_CAPTURE) { await page.locator('.chap-tome').first().scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await page.screenshot({ path: `${process.env.INKO_CAPTURE}-${l}.png` }); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

    await tete(page, 'Tome 1').click();
    await expect(tete(page, 'Tome 1')).toBeFocused();
    await expect(page.locator('.chapter-row')).toHaveCount(20);
    await tete(page, 'Tome 3').click();
    await expect(page.locator('.chapter-row')).toHaveCount(14);

    // Un numéro tapé ouvre le tome où il mène.
    await page.locator('#chapSearch').fill('14');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-chap="v14"]')).toBeFocused();
    await expect(tete(page, 'Tome 3')).toHaveAttribute('aria-expanded', 'true');

    // En sélection, l'en-tête prend le tome entier.
    await page.locator('#chapSelect').click();
    await tete(page, 'Tome 2').click();
    await expect(page.locator('.chap-selection-n')).toHaveText('6 chapitres');
    await page.locator('[data-sel="fin"]').click();

    await page.locator('#chapPlus').click();
    await page.getByRole('menuitemcheckbox', { name: 'Ranger par tomes' }).click();
    await expect(page.locator('.chap-tome')).toHaveCount(0);
    await expect(page.locator('.chapter-row')).toHaveCount(20);
});

test('six cents chapitres : la barre de défilement dit vrai avec les en-têtes', async ({ page }) => {
    await preparer(page, 'dark', 600, 10, []);
    await page.locator('#chapSearch').fill('5');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-chap="v5"]')).toBeFocused();
    await expect(page.locator('[data-chap="v5"]')).toBeInViewport();
    const hauteurs = await page.evaluate(() => [...new Set([...document.querySelectorAll('#chapsList > [data-lv-i]')].slice(0, -1).map((r) => Math.round(r.getBoundingClientRect().height)))]);
    expect(hauteurs).toHaveLength(1);
});

// Les couvertures de MangaDex, à côté du nom de chaque tome.
async function avecCouvertures(page, demandes) {
    const c = (tome, langue) => ({ tome, langue, url: `https://uploads.mangadex.org/covers/x/${langue}${tome}.jpg`, vignette: `https://uploads.mangadex.org/covers/x/${langue}${tome}.jpg.512.jpg` });
    await page.route(/\/api\/img/, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="384"><rect width="256" height="384" fill="#357"/></svg>' }));
    await page.route(/\/fiche\/couvertures/, (r) => { demandes.push(r.request().url()); return r.fulfill({ json: { site: 'https://mangadex.org/title/x', couvertures: [c('1', 'ja'), c('2', 'ja'), c('1', 'fr'), c('3', 'ja')] } }); });
}
test('la couverture de chaque tome est dans son en-tête, et suit la langue choisie dans l’aperçu', async ({ page }) => {
    const demandes = [];
    await avecCouvertures(page, demandes);
    await preparer(page, 'dark', 20, 6, []);
    const couv = (nom) => tete(page, nom).locator('.chap-tome-couv img');
    await expect(couv('Tome 3')).toHaveAttribute('src', /ja3\.jpg\.256\.jpg$/);
    await expect(couv('Tome 1')).toHaveAttribute('src', /ja1\.jpg/);
    await expect(couv('Pas encore en tome')).toHaveCount(0);
    expect(demandes).toHaveLength(1);
    // Plier un tome garde sa couverture, et le focus.
    await tete(page, 'Tome 2').click();
    await expect(tete(page, 'Tome 2')).toBeFocused();
    await expect(couv('Tome 2')).toHaveCount(1);

    await page.locator('[data-tab="apercu"]').click();
    await page.locator('#couverturesBlock').getByRole('button', { name: 'Français' }).click();
    await page.locator('[data-tab="chapitres"]').click();
    await expect(couv('Tome 1')).toHaveAttribute('src', /fr1\.jpg/);
    await expect(couv('Tome 2')).toHaveAttribute('src', /ja2\.jpg/);   // pas de couverture française : la japonaise
});

test('les couvertures arrivées après la liste ne prennent pas le focus', async ({ page }) => {
    await avecCouvertures(page, []);
    let donner; const attente = new Promise((r) => { donner = r; });
    await page.route(/\/fiche\/couvertures/, async (r) => { await attente; await r.fallback(); });
    await preparer(page, 'light', 20, 6, []);
    await page.locator('[data-chap="v14"]').focus();
    await expect(page.locator('.chap-tome-couv')).toHaveCount(0);
    donner();
    await expect(page.locator('.chap-tome-couv img')).toHaveCount(3);
    await expect(page.locator('[data-chap="v14"]')).toBeFocused();
});
