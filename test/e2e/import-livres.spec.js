// FMT-06 : MOBI, AZW3 et FB2 s'importent, convertis en EPUB dans le navigateur.
// Les trois livres Kindle de test/fixtures/livres viennent de calibre, à partir
// d'un même petit texte écrit pour l'essai. Les imports sont supprimés à la fin.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const JSZip = require(path.join(__dirname, '..', '..', 'web', 'assets', 'vendor', 'jszip.min.js'));
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const livre = (nom) => fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'livres', nom));

/** Convertit sans importer, et rend le contenu de l'EPUB obtenu. */
async function convertir(page, nom, octets) {
    const r = await page.evaluate(async ([n, b64]) => {
        const o = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        try {
            const f = await window.MH.livreVersEpub.versEpub(new File([o], n));
            const u = new Uint8Array(await f.arrayBuffer());
            let s = '';
            for (let i = 0; i < u.length; i += 8000) s += String.fromCharCode(...u.subarray(i, i + 8000));
            return { nom: f.name, zip: btoa(s) };
        } catch (e) { return { erreur: e.message }; }
    }, [nom, octets.toString('base64')]);
    if (r.erreur) return r;
    const zip = await JSZip.loadAsync(Buffer.from(r.zip, 'base64'));
    const lire = (n) => zip.file(n).async('string');
    const chap = Object.keys(zip.files).filter((n) => /chap\d+\.xhtml$/.test(n)).sort();
    return { nom: r.nom, noms: Object.keys(zip.files), opf: await lire('OEBPS/content.opf'), nav: await lire('OEBPS/nav.xhtml'), chap: await Promise.all(chap.map(lire)) };
}

const FB2 = `<?xml version="1.0" encoding="windows-1252"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
<description><title-info><genre>child_tale</genre><author><first-name>Autrice</first-name><last-name>Essai</last-name></author>
<book-title>Été FMT06</book-title><annotation><p>Un conte.</p></annotation><keywords>Conte, Mer</keywords><coverpage><image l:href="#c.png"/></coverpage><lang>fr</lang><sequence name="Les saisons" number="2"/></title-info></description>
<body><title><p>Été FMT06</p></title>
<section><title><p>Première partie</p></title><epigraph><p>À la mer.</p></epigraph>
  <section><title><p>Le départ</p></title><p>Une <emphasis>valise</emphasis> bleue<a l:href="#n1" type="note">1</a>.</p><empty-line/><image l:href="#c.png"/></section>
  <section><title><p>L’arrivée</p></title><poem><stanza><v>Un vers,</v><v>puis deux.</v></stanza></poem></section>
</section>
<section><p><strong>Seconde partie</strong></p><p>Fin.</p><script>alert(1)</script></section></body>
<body name="notes"><section id="n1"><title><p>1</p></title><p>Achetée la veille.</p></section></body>
<binary id="c.png" content-type="image/png">iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==</binary>
</FictionBook>`;

test.beforeEach(async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/import.html');
    await expect(page.locator('#imDrop')).toContainText('MOBI');
});

// Ancien format, format récent, et fichier « double » qui porte les deux.
for (const nom of ['ancien.mobi', 'recent.azw3', 'double.mobi']) {
    test(`${nom} : sommaire, texte entier, images, couverture et liens`, async ({ page }) => {
        const r = await convertir(page, nom, livre(nom));
        expect(r.erreur).toBeUndefined();
        expect(r.nom).toBe(nom.replace(/\.\w+$/, '.epub'));
        expect([...r.nav.matchAll(/<li><a [^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(['Le vieux port', 'La forêt', 'Le retour', 'Notes']);
        expect(r.chap).toHaveLength(4);
        for (const [i, mots] of [['Première phrase du livre', 'Dernière phrase du port.'], ['Deuxième chapitre', 'Dernière phrase de la forêt.'], ['Fin de l’histoire.'], ['Le texte de la première note.']].entries()) {
            for (const m of mots) expect(r.chap[i]).toContain(m);
        }
        expect(r.chap[0]).toMatch(/<(i|span style="font-style:italic")>une pensée en italique</);
        expect(r.chap.join('')).not.toContain('\uFFFD');
        // L'image du chapitre et la couverture sont dans le livre.
        const image = /<img src="(img\d+\.\w+)"/.exec(r.chap[1])[1];
        expect(r.noms).toContain('OEBPS/' + image);
        expect(r.opf).toMatch(/<item id="couverture" href="img\d+\.\w+" media-type="image\/\w+" properties="cover-image"\/>/);
        expect(r.opf).toContain('<dc:title>Essai FMT06</dc:title>');
        expect(r.opf).toContain('<dc:creator>Autrice Essai</dc:creator>');
        expect(r.opf).toContain('<dc:language>fr</dc:language>');
        // « Retour au vieux port » mène au bon endroit du premier chapitre.
        const repere = /href="chap001\.xhtml#(repere\d+)">vieux port</.exec(r.chap[2])[1];
        expect(r.chap[0].slice(r.chap[0].indexOf(`id="${repere}"`) - 80)).toMatch(/^[\s\S]{0,80}id="[^"]+"[\s\S]{0,80}>1</);
    });
}

test('FB2 : parties, notes au bas du chapitre, série, et rien d’exécutable', async ({ page }) => {
    const r = await convertir(page, 'ete.fb2', Buffer.from(FB2.replace(/’/g, '\x92'), 'latin1'));
    expect(r.erreur).toBeUndefined();
    expect([...r.nav.matchAll(/<li><a [^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(['Été FMT06', 'Première partie', 'Le départ', 'L’arrivée', 'Seconde partie']);
    const depart = r.chap[2];
    expect(depart).toContain('Une <em>valise</em> bleue<a epub:type="noteref" href="#n1">1</a>.');
    expect(depart).toMatch(/<aside epub:type="footnote" id="n1">[\s\S]*Achetée la veille\./);
    expect(depart).toMatch(/<img src="img0001\.png"/);
    expect(r.chap[3]).toContain('<p>Un vers,</p><p>puis deux.</p>');
    expect(r.chap.join('')).not.toContain('<script');
    expect(r.opf).toContain('<meta name="calibre:series" content="Les saisons"/>');
    expect(r.opf).toContain('<dc:subject>Mer</dc:subject>');
});

test('un livre verrouillé ou abîmé est refusé avec une raison claire', async ({ page }) => {
    const verrou = Buffer.from(livre('recent.azw3'));
    verrou.writeUInt16BE(2, verrou.readUInt32BE(78) + 12);
    expect((await convertir(page, 'a.azw3', verrou)).erreur).toContain('Ce livre est protégé');
    expect((await convertir(page, 'b.mobi', Buffer.from('pas un livre'))).erreur).toBe('Ce fichier n’est pas un livre MOBI');
    expect((await convertir(page, 'c.fb2', Buffer.from('<html/>'))).erreur).toBe('Ce fichier FB2 est illisible');
    // Coupé en plein milieu : rien n'est rangé comme si le livre était entier.
    expect((await convertir(page, 'd.mobi', livre('ancien.mobi').subarray(0, 3500))).erreur).toContain('Ce livre est abîmé');
});

test('un AZW3 importé s’ouvre dans le lecteur', async ({ page }) => {
    test.setTimeout(90000);
    let id;
    try {
        await page.locator('#imFile').setInputFiles([{ name: 'essai-fmt06.azw3', mimeType: 'application/octet-stream', buffer: livre('recent.azw3') }]);
        await expect(page.locator('.im-q-item.ok')).toHaveCount(1, { timeout: 30000 });
        id = await page.evaluate(async () => { const l = await window.API.local.list(); return (l.items || l).find((x) => x.title === 'Essai FMT06')?.id; });
        expect(id).toBeTruthy();
        await page.goto(`/localreader.html?id=${encodeURIComponent(id)}&type=epub`);
        await expect(page.locator('#lrText')).toContainText('Première phrase du livre', { timeout: 20000 });
        await expect(page.locator('#lrChapters option')).toHaveText(['Le vieux port', 'La forêt', 'Le retour', 'Notes']);
        await page.locator('#lrChapters').selectOption({ label: 'La forêt' });
        await expect(page.locator('#lrText img')).toHaveJSProperty('complete', true);
        expect(await page.locator('#lrText img').evaluate((i) => i.naturalWidth)).toBeGreaterThan(10);
    } finally {
        if (id) await page.evaluate((x) => window.API.local.remove(x).catch(() => {}), id).catch(() => {});
    }
});
