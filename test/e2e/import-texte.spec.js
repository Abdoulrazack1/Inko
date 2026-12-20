// FMT-07 : un texte, un Markdown et un DOCX s'importent, convertis en EPUB
// dans le navigateur. Les imports d'essai sont supprimés à la fin.
const { test, expect } = require('@playwright/test');
const path = require('path');
const JSZip = require(path.join(__dirname, '..', '..', 'web', 'assets', 'vendor', 'jszip.min.js'));
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

async function docx() {
    const z = new JSZip();
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    z.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
    z.file('word/document.xml', `<?xml version="1.0"?><w:document ${W}><w:body>
        <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Ouverture</w:t></w:r></w:p>
        <w:p><w:r><w:t>Le premier paragraphe du document Word.</w:t></w:r></w:p>
        <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Clôture</w:t></w:r></w:p>
        <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Fin en gras.</w:t></w:r></w:p></w:body></w:document>`);
    z.file('docProps/core.xml', '<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Essai Word FMT07</dc:title><dc:creator>Autrice Essai</dc:creator></cp:coreProperties>');
    return z.generateAsync({ type: 'nodebuffer' });
}

test('texte, Markdown et DOCX deviennent des EPUB lisibles', async ({ page }) => {
    test.setTimeout(90000);
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/import.html');
    await expect(page.locator('#imDrop')).toContainText('Markdown');
    const ids = [];
    try {
        await page.locator('#imFile').setInputFiles([
            { name: 'essai-md.md', mimeType: 'text/markdown', buffer: Buffer.from('# Essai Markdown FMT07\n\n## Un\n\nDu **gras**.\n\n## Deux\n\nLa suite.') },
            { name: 'essai-texte-fmt07.txt', mimeType: 'text/plain', buffer: Buffer.from('Chapitre 1\n\nIl était une fois.\n\nChapitre 2\n\nFin.') },
            { name: 'essai-word.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: await docx() },
        ]);
        await expect(page.locator('.im-q-item.encours')).toHaveCount(0, { timeout: 30000 });
        await expect(page.locator('.im-q-item.ok')).toHaveCount(3);
        const ranges = await page.evaluate(async () => {
            const l = await window.API.local.list();
            const out = {};
            for (const e of (l.items || l).filter((x) => /FMT07|fmt07/i.test(x.title || ''))) {
                const r = await fetch(window.API.local.fileUrl(e.id), { credentials: 'include' });
                const zip = await window.JSZip.loadAsync(await r.arrayBuffer());
                const chap = Object.keys(zip.files).filter((n) => /chap\d+\.xhtml$/.test(n)).sort();
                out[e.title] = { id: e.id, type: e.type, mimetype: await zip.file('mimetype').async('string'),
                    opf: await zip.file('OEBPS/content.opf').async('string'),
                    chap: await Promise.all(chap.map((n) => zip.file(n).async('string'))) };
            }
            return out;
        });
        Object.values(ranges).forEach((r) => ids.push(r.id));
        expect(Object.keys(ranges).sort()).toEqual(['Essai Markdown FMT07', 'Essai Word FMT07', 'essai-texte-fmt07']);
        for (const r of Object.values(ranges)) { expect(r.type).toBe('epub'); expect(r.mimetype).toBe('application/epub+zip'); }
        const md = ranges['Essai Markdown FMT07'];
        expect(md.chap).toHaveLength(2);
        expect(md.chap[0]).toContain('<h1>Un</h1>');
        expect(md.chap[0]).toContain('<strong>gras</strong>');
        const w = ranges['Essai Word FMT07'];
        expect(w.opf).toContain('<dc:creator>Autrice Essai</dc:creator>');
        expect(w.chap[1]).toContain('<strong>Fin en gras.</strong>');
        expect(ranges['essai-texte-fmt07'].chap.map((c) => /<h1>(.*?)<\/h1>/.exec(c)[1])).toEqual(['Chapitre 1', 'Chapitre 2']);
        // Le lecteur l'ouvre comme n'importe quel EPUB.
        await page.goto(`/localreader.html?id=${encodeURIComponent(md.id)}&type=epub`);
        await expect(page.getByText('Du gras.').first()).toBeVisible({ timeout: 20000 });
    } finally {
        await page.evaluate(async (l) => { for (const id of l) await window.API.local.remove(id).catch(() => {}); }, ids).catch(() => {});
    }
});
