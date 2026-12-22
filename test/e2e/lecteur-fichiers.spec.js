// UXD-27 : un fichier importé s'ouvre dans le même lecteur que le reste —
// barre, réglages de lecture, avancement. Les imports d'essai sont supprimés.
const { test, expect } = require('@playwright/test');
const path = require('path');
const JSZip = require(path.join(__dirname, '..', '..', 'web', 'assets', 'vendor', 'jszip.min.js'));
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
async function importer(page, fichier, titre, type) {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/import.html');
    await page.locator('#imFile').setInputFiles([fichier]);
    await expect(page.locator('.im-q-item.ok')).toHaveCount(1, { timeout: 30000 });
    const id = await page.evaluate(async (t) => { const l = await window.API.local.list(); return (l.items || l).find((x) => (x.title || '').includes(t)).id; }, titre);
    await page.goto(`/localreader.html?id=${encodeURIComponent(id)}&type=${type}`);
    return id;
}
const oublier = (page, id) => page.evaluate((i) => window.API.local.remove(i), id).catch(() => {});

for (const [nom, width, height] of [['téléphone', 390, 844], ['bureau', 1280, 800]]) test('un livre importé : chapitres nommés, réglages, place gardée — ' + nom, async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height });
    const p = 'Le vent se leva sur la plaine, et la caravane reprit sa marche.\n\n'.repeat(50);
    const titre = 'Livre barres ' + nom;
    const id = await importer(page, { name: 'barres.md', mimeType: 'text/markdown', buffer: Buffer.from(`# ${titre}\n\n## La route\n\n${p}## Le puits\n\n${p}`) }, titre, 'epub');
    try {
        await expect(page.locator('#lrText')).toContainText('caravane');
        await expect(page.locator('#lrTitle')).toHaveText(titre);
        await expect(page.locator('#lrChapters option')).toHaveText(['La route', 'Le puits']);
        expect((await page.locator('#lrBar').boundingBox()).height).toBeLessThanOrEqual(51);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

        // Les réglages des romans, appliqués et gardés.
        await page.locator('#lrReglages').click();
        await page.locator('#novelSettings [data-val="sepia"]').click();
        await expect(page.locator('#novelWrap')).toHaveCSS('background-color', 'rgb(241, 231, 208)');
        await expect(page.locator('#novelSettings [data-key="mode"]')).toHaveCount(0);
        if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + nom + '.png' });
        // Le « retour » referme la feuille, il ne quitte pas le livre.
        await page.goBack();
        await expect(page.locator('#novelSettings')).toHaveCount(0);
        await expect(page.locator('#lrText')).toContainText('caravane');

        // Le chapitre suivant, une place dedans, et on la retrouve.
        await page.locator('#lrSuite').scrollIntoViewIfNeeded();
        await expect(page.locator('#lrSuite strong')).toHaveText('Le puits');
        await page.locator('#lrSuite').click();
        await expect(page.locator('#lrChapters')).toHaveValue('1');
        await expect(page.locator('#lrSuite')).toBeHidden();
        await page.evaluate(() => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) / 2));
        await expect(page.locator(width < 900 ? '#piedPct' : '#lrOu')).toHaveText(/^(49|50|51) %$/);
        await expect.poll(() => page.evaluate((i) => JSON.parse(localStorage.getItem('inko_lr_progress_v1'))[i]?.pct, id)).toBeGreaterThan(45);
        await page.reload();
        await expect(page.locator('#lrChapters')).toHaveValue('1');
        await expect(page.locator('#novelWrap')).toHaveCSS('background-color', 'rgb(241, 231, 208)');
        await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300);
    } finally { await oublier(page, id); }
});

test('des planches importées : la page en cours, et le curseur y mène', async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 390, height: 844 });
    const z = new JSZip();
    for (let i = 1; i <= 5; i++) z.file(`${i}.png`, PIXEL);
    const id = await importer(page, { name: 'Planches barres.cbz', mimeType: 'application/vnd.comicbook+zip', buffer: await z.generateAsync({ type: 'nodebuffer' }) }, 'Planches barres', 'cbz');
    try {
        await expect(page.locator('#lrTitle')).toHaveText('Planches barres');
        await expect(page.locator('#piedPct')).toHaveText('1 / 5');
        await expect(page.locator('#piedSuiv')).toBeHidden();
        await expect(page.locator('#lrReglages')).toBeHidden();
        await page.locator('#piedCurseur').fill('50');
        await expect(page.locator('#piedPct')).toHaveText('3 / 5');
        if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + 'cbz.png' });
    } finally { await oublier(page, id); }
});
