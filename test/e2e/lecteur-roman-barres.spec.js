// UXD-27 : au téléphone, le lecteur de romans tient en une barre en haut et
// une en bas, qui s'effacent en lisant ; les réglages laissent voir le texte.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const TEXTE = '<h2>I. La route</h2>' + '<p>Le vent se leva sur la plaine, et la caravane reprit sa marche vers les collines, sans un mot.</p>'.repeat(60);
async function ouvrir(page) {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/mangas\/barres-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'barres-e2e', title: 'La caravane des sables', genres: [], authors: [], cover: '' } }));
    await page.route(/\/mangas\/barres-e2e\/chapters/, (r) => r.fulfill({ json: { results: [3, 2, 1].map((n) => ({ id: 'b' + n, chapter: String(n), title: 'Chapitre ' + n })), total: 3 } }));
    await page.route(/\/chapters\/b\d\/text/, (r) => r.fulfill({ json: { title: 'Chapitre 2', content: TEXTE } }));
    await page.route(/\/me\/(progress|read-chapters)/, (r) => r.fulfill({ json: {} }));
    await page.goto('/lecture.html?manga=barres-e2e&chapter=b2&source=novelbin');
    await expect(page.locator('#novelContent')).toContainText('caravane');
}
const nu = (page) => page.evaluate(() => document.body.classList.contains('lecteur-nu'));

test.describe('au téléphone', () => {
    test.use({ hasTouch: true });
    for (const largeur of [320, 390]) test(`une rangée en haut, une en bas, à ${largeur} px`, async ({ page }) => {
        await page.setViewportSize({ width: largeur, height: 760 });
        await ouvrir(page);
        const barre = page.locator('#novelToolbar'), pied = page.locator('#lecteurPied');
        expect((await barre.boundingBox()).height).toBeLessThanOrEqual(48);
        await expect(page.locator('.site-header')).toBeHidden();
        for (const b of await barre.locator('button:visible, select:visible').evaluateAll((l) => l.map((x) => { const r = x.getBoundingClientRect(); return [r.left, r.right]; }))) {
            expect(b[0]).toBeGreaterThanOrEqual(0); expect(b[1]).toBeLessThanOrEqual(largeur);
        }
        expect((await page.locator('#chapSelect').boundingBox()).width).toBeGreaterThan(70);

        // Le curseur déplace la lecture, et la suit.
        await expect(pied).toBeVisible();
        await page.locator('#piedCurseur').fill('50');
        await expect(page.locator('#piedPct')).toHaveText(/^(49|50|51) %$/);
        await page.locator('#piedCurseur').blur();
        await expect(page.locator('#piedTemps')).toHaveText(/min|^$/);

        // Descendre efface les barres, remonter les rend, toucher le centre bascule.
        await page.mouse.wheel(0, 300);
        await expect.poll(() => nu(page)).toBe(true);
        await page.waitForTimeout(400);   // fin du défilement adouci
        await page.mouse.wheel(0, -300);
        await expect.poll(() => nu(page)).toBe(false);
        await page.waitForTimeout(400);   // fin du défilement adouci
        await page.touchscreen.tap(largeur / 2, 400);
        expect(await nu(page)).toBe(true);
        await page.waitForTimeout(500);   // deux touchers, pas un double toucher (qui choisit un mot)
        await page.touchscreen.tap(largeur / 2, 400);
        expect(await nu(page)).toBe(false);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });

    test('les réglages laissent voir le texte, et « retour » les referme', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await ouvrir(page);
        await page.locator('#btnNovelSettings').tap();
        const feuille = page.locator('#novelSettings');
        await expect(feuille).toBeVisible();
        await page.waitForTimeout(300);
        expect((await feuille.boundingBox()).y).toBeGreaterThan(380);
        await feuille.locator('[data-val="sepia"]').tap();
        await expect(page.locator('#novelWrap')).toHaveCSS('background-color', 'rgb(241, 231, 208)');
        if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
        await page.goBack();
        await expect(feuille).toHaveCount(0);
        expect(page.url()).toContain('lecture.html');
    });
});

test('au bureau : les gestes rares sont dans « ⋯ », et un menu suivi d’une barre ne perd pas la page', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await ouvrir(page);
    await expect(page.locator('#lecteurPied')).toBeHidden();
    await expect(page.locator('#novelTimeLeft')).toContainText('min');
    await page.locator('#btnNovelPlus').click();
    const menu = page.locator('#novelPlusMenu');
    await expect(menu.getByRole('menuitem', { name: 'Télécharger pour lire hors-ligne' })).toBeVisible();
    await menu.getByRole('menuitem', { name: /Rechercher dans le chapitre/ }).click();
    await expect(menu).toBeHidden();
    await expect(page.locator('#novelFind')).toBeVisible();
    await page.waitForTimeout(200);
    await page.goBack();
    await expect(page.locator('#novelFind')).toHaveCount(0);
    expect(page.url()).toContain('lecture.html');

    // À la souris aussi, descendre dégage le texte ; approcher du haut rend la barre.
    await page.mouse.move(640, 500);
    await page.mouse.wheel(0, 700);
    await expect.poll(() => nu(page)).toBe(true);
    await page.mouse.move(640, 20);
    await expect.poll(() => nu(page)).toBe(false);
});

test('un seul papier : celui d’Inko, ou celui qu’on choisit, pour le texte comme pour les barres (UXD-65)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await ouvrir(page);
    const fonds = () => page.evaluate(() => ['#novelWrap', '#novelToolbar', 'body'].map((s) => getComputedStyle(document.querySelector(s)).backgroundColor));
    const uni = async (couleur) => expect.poll(fonds).toEqual([couleur, couleur, couleur]);
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
    // Rien de choisi : le papier de l'interface, et il change avec elle.
    await page.evaluate(() => window.Theme.apply('light'));
    await uni('rgb(253, 252, 250)');
    await page.evaluate(() => window.Theme.apply('dark'));
    await uni('rgb(21, 21, 24)');
    // Un papier choisi vaut pour toute la page, sans changer le thème d'Inko.
    const avant = await page.evaluate(() => window.Storage.getPref('theme'));
    await page.locator('#btnNovelSettings').click();
    const panneau = page.locator('#novelSettings');
    await panneau.getByRole('button', { name: 'Sépia' }).click();
    await uni('rgb(241, 231, 208)');
    await expect(panneau.getByRole('button', { name: 'Sépia' })).toHaveAttribute('aria-pressed', 'true');
    expect(await theme()).toBe('light');
    expect(await page.evaluate(() => document.querySelector('meta[name="theme-color"]').content)).toBe('#f1e7d0');
    await page.evaluate(() => window.Theme.apply());   // un autre onglet, le système : le papier reste
    await uni('rgb(241, 231, 208)');
    expect(await page.evaluate(() => window.Storage.getPref('theme'))).toBe(avant);
    await panneau.getByRole('button', { name: 'Comme Inko' }).click();
    expect((await fonds())[0]).not.toBe('rgb(241, 231, 208)');
    expect(await page.evaluate(() => document.documentElement.dataset.papier)).toBeUndefined();
    // Un livre ouvert n'a ni pied de site ni bouton « haut de page ».
    await expect(page.locator('#btnBackTop')).toBeHidden();
    await expect(page.locator('footer:visible')).toHaveCount(0);
});

test('le panneau des notes : la position en pourcentage, et plus rien au clavier une fois fermé', async ({ page }) => {
    await ouvrir(page);
    const panneau = page.locator('.notes-panel');
    await page.locator('#btnNotes').click();
    await expect(panneau).toBeVisible();
    await expect(panneau).toContainText('La caravane des sables · Chap. 2 · 0 %');
    await expect(page.locator('#mh-bandeau')).toHaveCount(0);   // le conseil du début couvrait les boutons
    await page.keyboard.press('Escape');
    await expect(panneau).toBeHidden();
    await expect(page.locator('#btnNotes')).toBeFocused();
});
