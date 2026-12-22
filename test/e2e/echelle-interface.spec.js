// A11-03 : la taille de l'interface, de 90 à 150 %, sans casser la mise en page.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement, toutesRubriques } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const PAGES = ['/accueil.html', '/catalogue.html', '/bibliotheque.html', '/recherche.html', '/parametres.html', '/stats.html', '/sources.html', '/historique.html'];
const deborde = (page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);

async function poser(page, echelle) {
    await page.addInitScript((v) => {
        try {
            const p = JSON.parse(localStorage.getItem('mh_prefs') || '{}');
            p.echelle = v;
            localStorage.setItem('mh_prefs', JSON.stringify(p));
        } catch (e) { /* noop */ }
    }, echelle);
}

for (const [largeur, hauteur] of [[390, 844], [1280, 800]]) {
    test(`150 % puis 90 % à ${largeur} px : rien ne déborde`, async ({ page }) => {
        test.setTimeout(90000);
        await page.setViewportSize({ width: largeur, height: hauteur });
        await passerPremierLancement(page, { consentement: true });
        await poser(page, '150');
        for (const p of PAGES) {
            await page.goto(p);
            await toutesRubriques(page);
            await page.waitForTimeout(600);
            const z = await page.evaluate(() => document.documentElement.style.zoom);
            // À 390 px, le plafond (360 px utiles) ramène 150 % à 108 %.
            expect(z, p).toBe(largeur === 390 ? '1.08' : '1.5');
            expect(await deborde(page), p + ' à 150 %').toBe(false);
        }
        await poser(page, '90');
        for (const p of PAGES) {
            await page.goto(p);
            await toutesRubriques(page);
            await page.waitForTimeout(400);
            expect(await page.evaluate(() => document.documentElement.style.zoom), p).toBe('0.9');
            expect(await deborde(page), p + ' à 90 %').toBe(false);
        }
    });
}

test('le réglage s’applique tout de suite, et pas dans le lecteur', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#lecture');
    const groupe = page.getByRole('group', { name: 'Taille de l’interface' }).or(page.locator('#segEchelle'));
    await groupe.getByRole('button', { name: '130 %' }).click();
    await expect.poll(() => page.evaluate(() => document.documentElement.style.zoom)).toBe('1.3');
    await page.goto('/chapitre.html?manga=x&chapter=y&source=mangadex');
    expect(await page.evaluate(() => document.documentElement.style.zoom)).toBe('');
    await page.goto('/parametres.html#lecture');
    await page.locator('#segEchelle').getByRole('button', { name: '100 %' }).click();
    await expect.poll(() => page.evaluate(() => document.documentElement.style.zoom)).toBe('');
});
