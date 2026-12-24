// UXD-127 : un roman se retrouve au chapitre qu'on vient d'ouvrir, même sans avoir défilé.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });

const ID = 'progression-roman-e2e';
/** Ouvre le premier chapitre ; rend ce qui part au serveur pour cette série. */
async function ouvrir(page, paragraphes) {
    await figer(page, 'light');
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'La Traversée', genres: [], authors: [], cover: '', status: 'ongoing' } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [{ id: 'pr-c2', chapter: '2', title: 'La nuit' }, { id: 'pr-c1', chapter: '1', title: 'La plaine' }], total: 2 } }));
    await page.route(/\/chapters\/pr-c\d\/text/, (r) => r.fulfill({ json: { title: 'La plaine', content: '<p>Le vent se leva sur la plaine immense.</p>'.repeat(paragraphes) } }));
    const envois = [];
    page.on('request', (q) => { if (/\/me\/(progress|read-chapters)/.test(q.url()) && q.method() !== 'GET') envois.push(`${/progress/.test(q.url()) ? 'place' : 'lu'} ${JSON.parse(q.postData() || '{}').chapterId}`); });
    await page.goto(`/lecture.html?manga=${ID}&chapter=pr-c1&source=novelbin`);
    await expect(page.locator('#novelContent')).toContainText('Le vent se leva');
    return envois;
}

test('ouvrir un chapitre puis le suivant : la place suit, sans rien marquer lu', async ({ page }) => {
    const envois = await ouvrir(page, 80);
    await expect.poll(() => envois).toEqual(['place pr-c1']);
    await page.keyboard.press('n');
    await expect(page).toHaveURL(/pr-c2/);
    await expect.poll(() => envois).toEqual(['place pr-c1', 'place pr-c2']);
    await page.waitForTimeout(4500);
    expect(envois).toEqual(['place pr-c1', 'place pr-c2']);
});

test('un chapitre qui tient à l’écran finit par compter comme lu', async ({ page }) => {
    const envois = await ouvrir(page, 2);
    await expect.poll(() => envois, { timeout: 9000 }).toEqual(['place pr-c1', 'lu pr-c1']);
});
