// A11-06 : un roman en arabe se lit de droite à gauche, pages comprises ; un
// roman japonais garde sa langue même si la source se trompe. Source simulée.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const ID = 'ecritures-e2e';
const ouvrir = async (page, contenu, langue) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'Roman', genres: [], authors: [], cover: '', status: 'ongoing' } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [{ id: 'ec-1', chapter: '1', title: 'Chapitre 1', lang: langue }], total: 1 } }));
    await page.route(/\/chapters\/ec-1\/text/, (r) => r.fulfill({ json: { title: 'Chapitre 1', content: contenu } }));
    await page.goto(`/lecture.html?manga=${ID}&chapter=ec-1&source=novelbin`);
    return page.locator('#novelContent');
};

test('arabe : de droite à gauche, et la suite est à gauche en mode pages', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mh_prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('mh_prefs') || '{}'), novel_mode: 'pages' })));
    const texte = await ouvrir(page, '<p>كان يا ما كان في قديم الزمان ملك عظيم الشأن يحب القصص.</p>'.repeat(120) + '<p>Une phrase en français.</p>', 'fr');
    await expect(texte).toHaveAttribute('dir', 'rtl');
    await expect(texte).toHaveAttribute('lang', 'ar');
    const sens = (s) => s.evaluate((p) => getComputedStyle(p).direction);
    expect(await sens(texte.locator('p').first())).toBe('rtl');
    expect(await sens(texte.locator('p').last())).toBe('ltr');

    const x = () => texte.evaluate((c) => Math.round(c.scrollLeft));
    expect(await x()).toBe(0);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(x).toBeLessThan(-100);
    await page.waitForTimeout(600);
    await expect(page.locator('#piedTemps')).not.toHaveText('');
    await page.keyboard.press('ArrowRight');
    await expect.poll(x).toBe(0);
});

test('japonais annoncé en français : la langue du texte l’emporte', async ({ page }) => {
    const texte = await ouvrir(page, '<p>吾輩は猫である。名前はまだ無い。</p>'.repeat(60), 'fr');
    await expect(texte).toHaveAttribute('lang', 'ja');
    await expect(texte).not.toHaveAttribute('dir', /./);
    expect(await texte.locator('p').first().evaluate((p) => getComputedStyle(p).lineBreak)).toBe('strict');
    await expect(page.locator('#novelTimeLeft')).toContainText('min');
    await page.evaluate(() => window.scrollTo(0, 0));
});

test('un bouton « suivant » (volume, casque, montre) tourne la page d’un roman', async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.setItem('mh_prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('mh_prefs') || '{}'), novel_mode: 'pages' }));
        window.__boutons = [];
        window.INKO_NATIF = { boutonsCasque: (...a) => { window.__boutons.push(a); }, toucherVolume: () => {} };
    });
    const texte = await ouvrir(page, '<p>Une phrase pour remplir plusieurs pages.</p>'.repeat(200), 'fr');
    await expect.poll(() => page.evaluate(() => window.__boutons)).toEqual([[true, 'Chapitre 1', 'Roman']]);
    const x = () => texte.evaluate((c) => Math.round(c.scrollLeft));
    await page.evaluate(() => window.INKO_toucheVolume('suivant'));
    await expect.poll(x).toBeGreaterThan(100);
    await page.waitForTimeout(600);
    await page.evaluate(() => window.INKO_toucheVolume('precedent'));
    await expect.poll(x).toBe(0);
});
