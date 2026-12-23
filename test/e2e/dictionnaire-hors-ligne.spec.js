// ROM-03 : dictionnaires hors ligne. Un petit dictionnaire StarDict est
// fabriqué ici, ajouté depuis les réglages de lecture, puis consulté sans
// réseau. Il vit dans le navigateur de test, jeté à la fin.
const { test, expect } = require('@playwright/test');
const zlib = require('zlib');
const { passerPremierLancement } = require('../helpers/e2e');
const { fabriquerZip } = require('../../server/test/helpers/zip');
test.use({ serviceWorkers: 'block' });

const ID = 'dico-e2e';
const PHRASE = 'Le vent se leva sur les plaines immenses.';

/** Un dictionnaire StarDict : { ifo, idx, dict } à partir de [mot, article]. */
function stardict(nom, articles, types) {
    const tries = [...articles].sort((a, b) => a[0].localeCompare(b[0]));
    let off = 0;
    const idx = [], dict = [];
    for (const [mot, texte] of tries) {
        const d = Buffer.from(texte);
        const pos = Buffer.alloc(8);
        pos.writeUInt32BE(off, 0); pos.writeUInt32BE(d.length, 4);
        idx.push(Buffer.from(mot + '\0'), pos);
        dict.push(d);
        off += d.length;
    }
    const idxB = Buffer.concat(idx);
    const ifo = `StarDict's dict ifo file\nversion=2.4.2\nbookname=${nom}\nwordcount=${tries.length}\nidxfilesize=${idxB.length}\nsametypesequence=${types}\n`;
    return { ifo, idx: idxB, dict: Buffer.concat(dict) };
}

async function ouvrir(page) {
    await passerPremierLancement(page, { consentement: true });
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'Roman de test', genres: [], authors: [], cover: '', status: 'ongoing', langs: ['fr'] } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [{ id: 'dc-c1', chapter: '1', title: 'Chapitre 1', lang: 'fr' }], total: 1 } }));
    await page.route(/\/chapters\/dc-c1\/text/, (r) => r.fulfill({ json: { title: 'Chapitre 1', content: `<p>${PHRASE}</p>` } }));
    await page.goto(`/lecture.html?manga=${ID}&chapter=dc-c1&source=novelbin`);
    await expect(page.locator('#novelContent')).toContainText(PHRASE);
}
const selectionner = (page, texte) => page.evaluate((t) => {
    const p = [...document.querySelectorAll('#novelContent p')].find((x) => x.textContent.includes(t));
    const n = p.firstChild, i = n.nodeValue.indexOf(t);
    const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + t.length);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}, texte);

async function fermer(page) {
    await page.locator('.mh-feuille').getByRole('button', { name: 'Fermer' }).click();
    await expect(page.locator('.mh-feuille')).toHaveCount(0);
}

async function ouvrirGestion(page) {
    await page.locator('#btnNovelSettings').click();
    await page.locator('#novelSettings').getByRole('tab', { name: 'Lecture' }).click();
    await page.locator('#nsDictionnaires').click();
    await expect(page.locator('.mh-feuille').filter({ hasText: 'Dictionnaires hors ligne' })).toBeVisible();
}

test('ajouter un dictionnaire, définir un mot sans réseau, le retirer', async ({ page, context }) => {
    await ouvrir(page);
    await ouvrirGestion(page);

    // Fichiers séparés, article compressé (.dict.dz), au format HTML.
    const fr = stardict('Petit Larousse de test', [
        ['plaine', '<b>plaine</b><br>Grande étendue de pays plat.<script>window.piege = 1</script>'],
        ['vent', 'Mouvement de l’air.'],
    ], 'h');
    await page.locator('#dicoInput').setInputFiles([
        { name: 'test.ifo', mimeType: 'text/plain', buffer: Buffer.from(fr.ifo) },
        { name: 'test.idx', mimeType: 'application/octet-stream', buffer: fr.idx },
        { name: 'test.dict.dz', mimeType: 'application/octet-stream', buffer: zlib.gzipSync(fr.dict) },
    ]);
    await expect(page.locator('#dicoEtat')).toHaveText('« Petit Larousse de test » ajouté : 2 mots.');

    // Une archive .zip, texte simple.
    const en = stardict('Mini English', [['wind', 'Moving air.']], 'm');
    await page.locator('#dicoInput').setInputFiles({ name: 'en.zip', mimeType: 'application/zip', buffer: fabriquerZip([['en/en.ifo', en.ifo], ['en/en.idx', en.idx, true], ['en/en.dict', en.dict, true]]) });
    await expect(page.locator('#dicoEtat')).toHaveText('« Mini English » ajouté : 1 mots.');
    await expect(page.locator('#dicoListe li')).toHaveCount(2);
    await fermer(page);

    // Sans réseau : « plaines » trouve « plaine », en texte seulement.
    await context.setOffline(true);
    try {
        await selectionner(page, 'plaines');
        await page.locator('#novelSelBar [data-sel="definir"]').click();
        const article = page.locator('.dico-article');
        await expect(article).toContainText('Grande étendue de pays plat.');
        await expect(article).toContainText('Petit Larousse de test');
        expect(await page.evaluate(() => window.piege)).toBeUndefined();
        await expect(article).not.toContainText('piege');
        await expect(article.locator('script, b')).toHaveCount(0);
        // Un mot trouvé se garde (STA-10) : la feuille se ferme au clavier.
        await expect(page.locator('.mh-feuille.ouverte')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(article).toHaveCount(0);

        await selectionner(page, 'immenses');
        await page.locator('#novelSelBar [data-sel="definir"]').click();
        await expect(page.locator('.dico-article')).toContainText('n’est dans aucun de tes dictionnaires');
        await fermer(page);
    } finally { await context.setOffline(false); }

    await ouvrirGestion(page);
    for (let i = 0; i < 2; i++) await page.locator('[data-retirer]').first().click();
    await expect(page.locator('#dicoListe')).toContainText('Aucun dictionnaire sur cet appareil.');
    expect(await page.evaluate(() => localStorage.getItem('inko_dicos_n'))).toBe('0');
});
