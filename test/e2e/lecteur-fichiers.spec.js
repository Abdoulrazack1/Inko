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
        await expect(page.locator('#lrReglages')).toBeVisible();
        await page.locator('#piedCurseur').fill('50');
        await expect(page.locator('#piedPct')).toHaveText('3 / 5');
        if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + 'cbz.png' });
    } finally { await oublier(page, id); }
});

/** Un CBZ de vraies pages, numérotées, dessinées par le navigateur. */
async function planches(page, n) {
    await page.goto('/import.html');
    const images = await page.evaluate((combien) => Array.from({ length: combien }, (_, i) => {
        const c = document.createElement('canvas'); c.width = 600; c.height = 900;
        const x = c.getContext('2d'); x.fillStyle = `hsl(${i * 50} 60% 70%)`; x.fillRect(0, 0, 600, 900); x.fillStyle = '#000'; x.font = '200px sans-serif'; x.fillText(String(i + 1), 240, 500);
        return c.toDataURL('image/png').split(',')[1];
    }), n);
    const z = new JSZip();
    images.forEach((b, i) => z.file(`${i + 1}.png`, Buffer.from(b, 'base64')));
    return z.generateAsync({ type: 'nodebuffer' });
}
const enVue = (page) => page.evaluate(() => [...document.querySelectorAll('.lr-images > .en-vue')].map((e) => +e.dataset.idx + 1));

test('M38 : un CBZ se lit page par page, à deux pages, et vers la gauche', async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await passerPremierLancement(page, { consentement: true });
    const id = await importer(page, { name: 'Planches tournees.cbz', mimeType: 'application/vnd.comicbook+zip', buffer: await planches(page, 6) }, 'Planches tournees', 'cbz');
    try {
        await expect(page.locator('#lrReglages')).toBeVisible();
        await page.keyboard.press('s');
        await page.locator('#lrVue [data-val="page"]').click();
        await page.keyboard.press('Escape');
        await expect(page.locator('#lrVue')).toHaveCount(0);
        expect(await enVue(page)).toEqual([1]);
        await page.keyboard.press('ArrowRight');
        await expect(page.locator('#lrOu')).toHaveText('2 / 6');
        // La page tient entière à l'écran, sans défilement.
        const b = await page.locator('.lr-images > .en-vue').boundingBox();
        expect(b.height).toBeGreaterThan(600); expect(b.y + b.height).toBeLessThanOrEqual(800);
        expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true);
        await page.keyboard.press('End');
        expect(await enVue(page)).toEqual([6]);
        await page.keyboard.press('Home');

        await page.locator('#lrReglages').click();
        await page.locator('#lrVue [data-val="double"]').click();
        await page.locator('#lrVue [data-val="rtl"]').click();
        await page.locator('#lrVue .rs-close').click();
        expect(await enVue(page)).toEqual([1]);   // la couverture, seule
        await page.keyboard.press('ArrowLeft');   // vers la gauche : on avance
        expect(await enVue(page)).toEqual([2, 3]);
        const [deux, trois] = [await page.locator('[data-idx="1"]').boundingBox(), await page.locator('[data-idx="2"]').boundingBox()];
        expect(trois.x + trois.width).toBeLessThanOrEqual(deux.x + 1);
        if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + 'double.png' });
        await expect.poll(() => page.evaluate((i) => JSON.parse(localStorage.getItem('inko_lr_progress_v1') || '{}')[i]?.page, id)).toBe(1);
        await page.reload();
        await expect.poll(() => enVue(page)).toEqual([2, 3]);
        await page.mouse.click(1000, 400);   // le côté droit revient en arrière
        await expect.poll(() => enVue(page)).toEqual([1]);
    } finally { await oublier(page, id); }
});

test('M38 : un PDF a ses barres tout de suite et ne garde que les pages proches', async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 390, height: 844 });
    const N = 30, objets = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${N}/Kids[${Array.from({ length: N }, (_, i) => `${3 + 2 * i} 0 R`).join(' ')}]>>`];
    for (let i = 0; i < N; i++) { const flux = `${(i % 5) / 5} .5 .7 rg 0 0 300 420 re f`; objets.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 420]/Contents ${4 + 2 * i} 0 R>>`, `<</Length ${flux.length}>>stream\n${flux}\nendstream`); }
    let pdf = '%PDF-1.4\n'; const places = [];
    objets.forEach((o, i) => { places.push(pdf.length); pdf += `${i + 1} 0 obj${o}endobj\n`; });
    const table = pdf.length;
    pdf += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${places.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${objets.length + 1}/Root 1 0 R>>\nstartxref\n${table}\n%%EOF`;
    const id = await importer(page, { name: 'Pages proches.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf, 'latin1') }, 'Pages proches', 'pdf');
    try {
        await expect(page.locator('#piedPct')).toHaveText('1 / 30');
        await expect(page.locator('.lr-feuille')).toHaveCount(30);
        await expect(page.locator('.lr-feuille canvas').first()).toBeVisible();
        await page.locator('#piedCurseur').fill('100');
        await expect(page.locator('.lr-feuille').last().locator('canvas')).toBeVisible();
        await expect(page.locator('#piedPct')).toHaveText('30 / 30');
        expect(await page.locator('.lr-feuille canvas').count()).toBeLessThan(20);
        await page.locator('#lrReglages').click();
        await page.locator('#lrVue [data-val="page"]').click();
        if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + 'pdf.png' });
        await page.goBack();   // le retour referme la feuille
        await expect(page.locator('#lrVue')).toHaveCount(0);
        await expect.poll(() => enVue(page)).toEqual([30]);
    } finally { await oublier(page, id); }
});

test('un livre en arabe se lit de droite à gauche, la suite est à gauche', async ({ page }) => {
    test.setTimeout(90000);
    const p = 'كان يا ما كان في قديم الزمان ملك عظيم الشأن يحب القصص.\n\n'.repeat(20);
    const id = await importer(page, { name: 'arabe.md', mimeType: 'text/markdown', buffer: Buffer.from(`# Essai rtl\n\n## الأول\n\n${p}## الثاني\n\n${p}`) }, 'Essai rtl', 'epub');
    try {
        const texte = page.locator('#lrText');
        await expect(texte).toHaveAttribute('dir', 'rtl');
        await expect(texte).toHaveAttribute('lang', 'ar');
        await page.keyboard.press('ArrowLeft');
        await expect(page.locator('#lrChapters')).toHaveValue('1');
        await page.keyboard.press('ArrowRight');
        await expect(page.locator('#lrChapters')).toHaveValue('0');
    } finally { await oublier(page, id); }
});
