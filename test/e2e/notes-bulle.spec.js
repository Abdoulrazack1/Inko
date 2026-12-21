// ROM-13 : dans le lecteur de romans, un appel de note ouvre la note en
// bulle au lieu de sauter en bas du chapitre. La source est simulée.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const ID = 'notes-bulle-e2e';
const CONTENU = `<p>Il entra dans la yourte<a id="appel1" href="#note1">[1]</a> sans un mot.</p>
${'<p>Un long paragraphe pour que la note soit loin, bien plus bas dans le chapitre.</p>'.repeat(40)}
<hr><p id="note1">[1] Tente ronde des nomades d’Asie centrale. <a href="#appel1">↩</a></p>`;

test('une note de bas de page s’ouvre en bulle, sans quitter sa ligne', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'Roman de test', genres: [], authors: [], cover: '', status: 'ongoing' } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [{ id: 'nb-c1', chapter: '1', title: 'Chapitre 1' }], total: 1 } }));
    await page.route(/\/chapters\/nb-c1\/text/, (r) => r.fulfill({ json: { title: 'Chapitre 1', content: CONTENU } }));
    await page.goto(`/lecture.html?manga=${ID}&chapter=nb-c1&source=novelbin`);
    const appel = page.locator('#novelContent a[href="#note1"]');
    await expect(appel).toHaveClass(/note-appel/);
    const y0 = await page.evaluate(() => scrollY);

    await appel.click();
    const bulle = page.locator('.note-bulle');
    await expect(bulle).toBeVisible();
    await expect(bulle.locator('.note-bulle-texte')).toHaveText('Tente ronde des nomades d’Asie centrale.');
    await expect(appel).toHaveAttribute('aria-expanded', 'true');
    expect(await page.evaluate(() => scrollY)).toBe(y0);
    expect(page.url()).not.toContain('#note1');
    const boite = await bulle.boundingBox();
    const vue = page.viewportSize();
    expect(boite.x).toBeGreaterThanOrEqual(0);
    expect(boite.x + boite.width).toBeLessThanOrEqual(vue.width);

    await page.keyboard.press('Escape');
    await expect(bulle).toHaveCount(0);
    await expect(appel).toBeFocused();

    // « Aller à la note » garde l'ancien chemin.
    await appel.click();
    await page.getByRole('button', { name: 'Aller à la note' }).click();
    await expect(bulle).toHaveCount(0);
    await expect(page.locator('#note1')).toBeInViewport();
});
