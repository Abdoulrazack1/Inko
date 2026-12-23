// ROM-02 : la barre d'actions sur un passage sélectionné dans un roman.
// La source est simulée ; les notes vont dans la base d'essai et sont retirées.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const ID = 'barre-passage-e2e';
const PHRASE = 'Le vent se leva sur la plaine immense.';

async function ouvrir(page) {
    await passerPremierLancement(page, { consentement: true });
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'Roman de test', genres: [], authors: [], cover: '', status: 'ongoing', langs: ['fr'] } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [{ id: 'bp-c1', chapter: '1', title: 'Chapitre 1', lang: 'fr' }], total: 1 } }));
    await page.route(/\/chapters\/bp-c1\/text/, (r) => r.fulfill({ json: { title: 'Chapitre 1', content: `<p>${PHRASE}</p><p>Elle reprit sa route vers le nord.</p>` } }));
    await page.goto(`/lecture.html?manga=${ID}&chapter=bp-c1&source=novelbin`);
    await expect(page.locator('#novelContent')).toContainText(PHRASE);
}
const selectionner = (page, texte) => page.evaluate((t) => {
    const p = [...document.querySelectorAll('#novelContent p')].find((x) => x.textContent.includes(t));
    const n = p.firstChild, i = n.nodeValue.indexOf(t);
    const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + t.length);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}, texte);
const actions = (page) => page.locator('#novelSelBar [data-sel]').evaluateAll((l) => l.map((b) => b.dataset.sel));

test('un passage : surligner, citer ; un mot : définir', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await ouvrir(page);
    try {
        await selectionner(page, PHRASE);
        await expect(page.locator('#novelSelBar')).toBeVisible();
        await expect.poll(() => actions(page)).toEqual(['annoter', 'citer', 'traduire', 'partager', 'ecouter', 'masquer']);
        await expect(page.locator('#novelSelBar [data-couleur]')).toHaveCount(4);
        // Les gestes rares se déplient.
        await expect(page.locator('[data-sel="masquer"]')).toBeHidden();
        await page.getByRole('button', { name: 'Autres actions' }).click();
        await expect(page.locator('[data-sel="masquer"]')).toBeVisible();

        await page.locator('#novelSelBar [data-sel="citer"]').click();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`« ${PHRASE} »\n— Roman de test, Chapitre 1`);

        await selectionner(page, PHRASE);
        await page.getByRole('button', { name: 'Surligner en vert' }).click();
        await expect.poll(() => page.evaluate(async (id) => ((await window.API.me.notes({ manga: id })).notes || []).map((n) => n.body), ID)).toEqual([`« ${PHRASE} »`]);
        await expect.poll(() => page.evaluate(() => (CSS.highlights.get('inko-cite-vert') || { size: 0 }).size)).toBeGreaterThan(0);

        // Un mot seul : « Définir » ouvre le Wiktionnaire dans la langue du texte.
        await context.route(/wiktionary\.org/, (r) => r.fulfill({ body: '<html><body>définition</body></html>', contentType: 'text/html' }));
        await selectionner(page, 'plaine');
        // ROM-11 : un mot ou un nom se renomme aussi depuis la sélection.
        await expect.poll(() => actions(page)).toEqual(['garder', 'definir', 'traduire', 'ecouter', 'remplacer', 'masquer']);
        const [onglet] = await Promise.all([context.waitForEvent('page'), page.locator('#novelSelBar [data-sel="definir"]').click()]);
        await expect.poll(() => onglet.url()).toBe('https://fr.wiktionary.org/wiki/plaine');
        await onglet.close();
    } finally {
        await page.evaluate(async (id) => {
            for (const n of (await window.API.me.notes({ manga: id })).notes || []) await window.API.me.removeNote(n.id);
        }, ID);
    }
});
