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
