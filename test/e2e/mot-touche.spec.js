// LEC-17 : toucher un mot japonais ouvre son sens, sans réseau ; on le garde
// avec sa phrase. Le dictionnaire est fabriqué ici et vit dans le navigateur
// de test, jeté à la fin.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { yomitan, JAPONAIS, KANJI } = require('../helpers/yomitan');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const TEXTE = '<p>昨日は学校へ行きました。そして食べませんでした。</p><p><ruby>学校<rt>がっこう</rt></ruby>で勉強しています。</p>' + '<p>吾輩は猫である。名前はまだ無い。</p>'.repeat(30);

async function ouvrir(page) {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/mangas\/jp-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'jp-e2e', title: 'Roman japonais', genres: [], authors: [], cover: '', status: 'ongoing', langs: ['ja'] } }));
    await page.route(/\/mangas\/jp-e2e\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'jp-c1', chapter: '1', title: '第一章', lang: 'ja' }], total: 1 } }));
    await page.route(/\/chapters\/jp-c1\/text/, (r) => r.fulfill({ json: { title: '第一章', lang: 'ja', content: TEXTE } }));
    await page.goto('/lecture.html?manga=jp-e2e&chapter=jp-c1&source=novelbin');
    await expect(page.locator('#novelContent')).toContainText('吾輩');
}
async function ajouterDictionnaire(page) {
    await page.locator('#btnNovelSettings').click();
    await page.locator('#novelSettings').getByRole('tab', { name: 'Lecture' }).click();
    await page.locator('#nsDictionnaires').click();
    await page.locator('#dicoInput').setInputFiles({ name: 'jmdict.zip', mimeType: 'application/zip', buffer: yomitan({ mots: JAPONAIS, kanji: KANJI }) });
    await expect(page.locator('#dicoEtat')).toHaveText('« Petit JMdict » ajouté : 8 mots.');
    // La langue se lit à l'écriture ; sans espaces, le toucher s'allume de lui-même.
    await expect(page.locator('#dicoListe li')).toContainText('Japonais');
    await expect(page.getByRole('switch', { name: /Toucher un mot pour le définir/ })).toBeChecked();
    await page.locator('.mh-feuille').getByRole('button', { name: 'Fermer' }).click();
    await expect(page.locator('.mh-feuille')).toHaveCount(0);
    if (await page.locator('#novelSettings').count()) await page.keyboard.press('Escape');
    await expect(page.locator('#novelSettings')).toHaveCount(0);
}
/** Le milieu du premier caractère de `texte`, dans la page. */
const point = (page, texte) => page.evaluate((t) => {
    const w = document.createTreeWalker(document.getElementById('novelContent'), NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
        const i = n.data.indexOf(t);
        if (i < 0) continue;
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
        const b = r.getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }
    throw new Error('absent : ' + t);
}, texte);
const cliquer = async (page, texte) => { const p = await point(page, texte); await page.mouse.click(p.x, p.y); };

test('au PC : un clic dans un verbe conjugué, sans réseau, puis on le garde', async ({ page, context }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await ouvrir(page);
    await ajouterDictionnaire(page);
    const gardes = [];
    await page.route(/\/me\/mots(\?|$)/, (r) => { gardes.push(r.request().postDataJSON()); r.fulfill({ json: { mot: {}, deja: false } }); });
    await page.evaluate(() => scrollTo(0, 0));

    const fiche = page.getByRole('dialog', { name: /^Sens de/ });
    await context.setOffline(true);
    await cliquer(page, 'べませ');
    await expect(fiche.getByRole('heading')).toHaveText('食べる');
    await expect(fiche).toContainText('たべる');
    await expect(fiche.locator('.dico-formes')).toHaveText('poli · négatif · passé');
    await expect(fiche).toContainText('1. to eat');
    await expect(fiche).toContainText('2. to live on, to subsist on');
    await context.setOffline(false);
    // Le mot entier est montré dans le texte.
    expect(await page.evaluate(() => [...CSS.highlights.get('inko-cible')].map(String))).toEqual(['食べませんでした']);

    await fiche.getByRole('button', { name: 'Garder ce mot' }).click();
    await expect(fiche).toHaveCount(0);
    expect(gardes).toHaveLength(1);
    expect(gardes[0]).toMatchObject({ mot: '食べる', langue: 'ja', phrase: 'そして食べませんでした。' });
    expect(gardes[0].definition).toMatch(/^\[たべる\] 1\. to eat/);

    // À travers un furigana ; Échap referme ; ailleurs aussi.
    await cliquer(page, '校');
    await expect(fiche.getByRole('heading')).toHaveText('学校');
    await page.keyboard.press('Escape');
    await expect(fiche).toHaveCount(0);

    // Éteint, un clic ne fait plus rien.
    await page.evaluate(() => window.Storage.setPref('dico_toucher', '0'));
    await cliquer(page, 'べませ');
    await page.waitForTimeout(250);
    await expect(fiche).toHaveCount(0);
});

test.describe('au doigt', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    test('le mot s’ouvre en bas, les barres restent, et un toucher à côté referme', async ({ page }) => {
        await ouvrir(page);
        await ajouterDictionnaire(page);
        await page.evaluate(() => scrollTo(0, 0));
        const p = await point(page, '強して');
        await page.touchscreen.tap(p.x, p.y);
        const fiche = page.getByRole('dialog', { name: 'Sens de « 勉強 »' });
        await expect(fiche).toContainText('study');
        await expect(page.locator('body')).not.toHaveClass(/lecteur-nu/);
        const b = await fiche.boundingBox();
        expect(b.y + b.height).toBeGreaterThan(844 - 60);
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width).toBeLessThanOrEqual(390);
        for (const bouton of await fiche.locator('button, a').all()) expect((await bouton.boundingBox()).height).toBeGreaterThanOrEqual(44);
        const t = await page.locator('#novelContent').boundingBox();
        await page.touchscreen.tap(195, Math.max(70, t.y + 4));
        await expect(fiche).toHaveCount(0);
    });
});

test('dans un livre importé aussi : le toucher, et « Définir » sur un seul caractère', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/import.html');
    await page.locator('#imFile').setInputFiles([{ name: 'neko.md', mimeType: 'text/markdown', buffer: Buffer.from('# 猫の本\n\n## 第一章\n\n昨日は学校へ行きました。\n') }]);
    await expect(page.locator('.im-q-item.ok')).toHaveCount(1, { timeout: 30000 });
    const id = await page.evaluate(async () => { const l = await window.API.local.list(); return (l.items || l).find((x) => (x.title || '').includes('猫の本')).id; });
    try {
        await page.goto(`/localreader.html?id=${encodeURIComponent(id)}&type=epub`);
        await expect(page.locator('#lrText')).toContainText('昨日');
        await page.evaluate(async (b64) => {
            await window.MH.charger('assets/js/dictionnaires.js');
            const o = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
            await window.MH.dictionnaires.ajouter([new File([o], 'jmdict.zip')], '');
            window.Storage.setPref('dico_toucher', '1');
        }, yomitan({ mots: JAPONAIS, kanji: KANJI }).toString('base64'));
        const p = await page.evaluate(() => {
            const n = [...document.querySelectorAll('#lrText p')].find((x) => x.textContent.includes('行き')).firstChild, i = n.nodeValue.indexOf('きまし');
            const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
            const b = r.getBoundingClientRect();
            return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
        });
        await page.mouse.click(p.x, p.y);
        await expect(page.getByRole('dialog', { name: 'Sens de « 行く »' })).toContainText('to go');
        await page.keyboard.press('Escape');

        await page.evaluate(() => {
            const n = [...document.querySelectorAll('#lrText p')].find((x) => x.textContent.includes('校')).firstChild, i = n.nodeValue.indexOf('校');
            getSelection().setBaseAndExtent(n, i, n, i + 1);
        });
        await page.locator('#novelSelBar').getByRole('button', { name: 'Définir' }).click();
        await expect(page.getByRole('dialog', { name: 'Sens de « 校 »' })).toContainText('exam, school');
    } finally { await page.evaluate((i) => window.API.local.remove(i), id).catch(() => {}); }
});
