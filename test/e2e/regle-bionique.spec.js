// ROM-14 : règle de lecture et lecture bionique dans le lecteur de romans.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });

const ID = 'regle-bionique-e2e';
test('règle qui suit le pointeur, fins de mots estompées, texte intact', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'Roman', genres: [], authors: [], cover: '', status: 'ongoing' } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [{ id: 'rb-c1', chapter: '1', title: 'Chapitre 1' }], total: 1 } }));
    await page.route(/\/chapters\/rb-c1\/text/, (r) => r.fulfill({ json: { title: 'Chapitre 1', content: '<p>Le lecteur suivait la ligne sans effort.</p><p>Deuxième paragraphe.</p>' } }));
    await page.goto(`/lecture.html?manga=${ID}&chapter=rb-c1&source=novelbin`);
    const texte = page.locator('#novelContent');
    await expect(texte).toContainText('Le lecteur suivait');
    const avant = await texte.innerHTML();

    await page.keyboard.press('s');
    const panneau = page.locator('#novelSettings');
    await panneau.getByRole('tab', { name: 'Lecture' }).click();
    await panneau.locator('#nsRegle').check();
    await panneau.locator('#nsBionique').check();
    await panneau.locator('#nsClose').click();

    // Règle : posée, et suit le pointeur.
    const regle = page.locator('#novelRegle');
    await expect(regle).toBeAttached();
    await page.mouse.move(400, 300);
    await expect.poll(() => regle.evaluate((r) => parseInt(r.style.top, 10))).toBe(300);
    // Bionique : des plages sur les fins de mots, et le DOM du chapitre n'a pas bougé.
    const n = await page.evaluate(() => CSS.highlights.get('inko-bionique')?.size || 0);
    expect(n).toBeGreaterThan(5);
    expect(await texte.innerHTML()).toBe(avant);

    // Gardés à l'ouverture suivante, puis retirés.
    await page.reload();
    await expect(texte).toContainText('Le lecteur suivait');
    await expect(regle).toBeAttached();
    await expect.poll(() => page.evaluate(() => CSS.highlights.get('inko-bionique')?.size || 0)).toBeGreaterThan(5);
    await page.keyboard.press('s');
    await panneau.getByRole('tab', { name: 'Lecture' }).click();
    await panneau.locator('#nsRegle').uncheck();
    await panneau.locator('#nsBionique').uncheck();
    await expect(regle).toHaveCount(0);
    expect(await page.evaluate(() => CSS.highlights.has('inko-bionique'))).toBe(false);
});
