// FMT-11 : un EPUB qui porte sa narration. Le son est un vrai fichier (du
// silence), joué par le navigateur : c'est lui qui fait avancer la page.
const { test, expect } = require('@playwright/test');
const path = require('path');
const JSZip = require(path.join(__dirname, '..', '..', 'web', 'assets', 'vendor', 'jszip.min.js'));
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block', locale: 'fr-FR', launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

function silence(secondes) {
    const n = 8000 * secondes, b = Buffer.alloc(44 + n, 128);
    b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8);
    b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34);
    b.write('data', 36); b.writeUInt32LE(n, 40);
    return b;
}
/** Une couverture muette, puis deux chapitres racontés. */
async function livre(titre) {
    const z = new JSZip(), page = (c) => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${c}</body></html>`;
    const smil = (n, l) => `<smil xmlns="http://www.w3.org/ns/SMIL" version="3.0"><body>${l.map(([id, a, b]) => `<par><text src="../textes/${n}.xhtml#${id}"/><audio src="../sons/${n}.wav" clipBegin="${a}s" clipEnd="${b}s"/></par>`).join('')}</body></smil>`;
    z.file('mimetype', 'application/epub+zip');
    z.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/l.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
    z.file('OEBPS/l.opf', `<package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/" version="3.0"><metadata><dc:title>${titre}</dc:title><dc:language>fr</dc:language><meta property="media:narrator">Lou Martin</meta></metadata>
        <manifest><item id="c" href="textes/c.xhtml" media-type="application/xhtml+xml"/><item id="u" href="textes/un.xhtml" media-type="application/xhtml+xml" media-overlay="su"/><item id="d" href="textes/deux.xhtml" media-type="application/xhtml+xml" media-overlay="sd"/>
        <item id="su" href="smil/un.smil" media-type="application/smil+xml"/><item id="sd" href="smil/deux.smil" media-type="application/smil+xml"/><item id="au" href="sons/un.wav" media-type="audio/wav"/><item id="ad" href="sons/deux.wav" media-type="audio/wav"/></manifest>
        <spine><itemref idref="c"/><itemref idref="u"/><itemref idref="d"/></spine></package>`);
    z.file('OEBPS/textes/c.xhtml', page('<h1>Couverture</h1>'));
    z.file('OEBPS/textes/un.xhtml', page('<p><span id="p1">Première phrase.</span> <span id="p2">Deuxième phrase.</span></p><p id="p3">Troisième, bien plus loin.</p>'));
    z.file('OEBPS/textes/deux.xhtml', page('<p id="p1">Le deuxième chapitre.</p>'));
    z.file('OEBPS/smil/un.smil', smil('un', [['p1', 0, .8], ['p2', .8, 60], ['p3', 60, 61]]));
    z.file('OEBPS/smil/deux.smil', smil('deux', [['p1', 0, 20]]));
    z.file('OEBPS/sons/un.wav', silence(62)); z.file('OEBPS/sons/deux.wav', silence(21));
    return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

test('la phrase entendue se voit, une phrase touchée s’entend, et le chapitre suit', async ({ page }) => {
    test.setTimeout(90000);
    const titre = 'Livre raconté ' + Date.now();
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/import.html');
    await page.locator('#imFile').setInputFiles([{ name: 'raconte.epub', mimeType: 'application/epub+zip', buffer: await livre(titre) }]);
    await expect(page.locator('.im-q-item.ok')).toHaveCount(1, { timeout: 30000 });
    const id = await page.evaluate(async (t) => { const l = await window.API.local.list(); return (l.items || l).find((x) => (x.title || '').includes(t)).id; }, titre);
    try {
        await page.goto(`/localreader.html?id=${encodeURIComponent(id)}&type=epub`);
        await expect(page.locator('#lrText')).toContainText('Couverture');
        // La couverture n'est pas racontée : on va au premier chapitre qui l'est.
        await page.getByRole('button', { name: 'Écouter le livre' }).click();
        await expect(page.locator('#lrChapters')).toHaveValue('1');
        const barre = page.getByRole('region', { name: 'Écoute du livre' }), dite = page.locator('#lrText .tts-reading');
        await expect(barre).toContainText('Lou Martin');
        await expect(dite).toHaveText('Deuxième phrase.', { timeout: 15000 });   // la première est passée toute seule
        expect((await bloquantes(page)).rapport).toBe('');
        if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + '.png' });
        await barre.getByRole('button', { name: 'Vitesse : 1×' }).click();
        await expect(barre.getByRole('button', { name: 'Vitesse : 1,25×' })).toBeVisible();
        await barre.getByRole('button', { name: 'Pause' }).click();
        await barre.getByRole('button', { name: 'Phrase précédente' }).click();
        await expect(dite).toHaveText('Première phrase.');
        await expect(barre.getByRole('button', { name: 'Reprendre' })).toBeVisible();
        // Du texte au son : toucher la troisième la fait entendre, et le chapitre suivant s'enchaîne.
        await page.locator('#lrText p').last().click();
        await expect(page.locator('#lrChapters')).toHaveValue('2', { timeout: 15000 });
        await expect(dite).toHaveText('Le deuxième chapitre.');
        await expect(barre.getByRole('button', { name: 'Pause' })).toBeVisible();
        await barre.getByRole('button', { name: 'Arrêter l’écoute' }).click();
        await expect(barre).toHaveCount(0);
        await expect(dite).toHaveCount(0);
    } finally { await page.evaluate((i) => window.API.local.remove(i), id).catch(() => {}); }
});
