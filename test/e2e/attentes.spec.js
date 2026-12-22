// UXD-28 : pendant l'attente, chaque page montre la forme de ce qui arrive, sans roue ni saut.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR', viewport: { width: 1280, height: 800 } });

const PAGES = [
    ['stats.html', '#stBody'], ['sources.html', '#sourcesGrid'], ['notes.html', '#jrBody'],
    ['notifications.html', '#ntList'], ['collections.html', '#listsState'],
    ['serie.html?id=ref-0&source=weebcentral', '#serieHero'],
];
/** Retient toutes les données jusqu'à l'appel de la fonction rendue. */
async function retenir(page) {
    let lacher = () => {};
    const porte = new Promise((r) => { lacher = () => r(undefined); });
    await page.route(/\/api\/(?!health|auth)/, async (r) => { await porte; await r.fallback(); });
    return lacher;
}

for (const [adresse, zone] of PAGES) {
    test(`${adresse.split('?')[0]} : la forme d’abord, le contenu ensuite`, async ({ page }) => {
        await figer(page, 'dark');
        const lacher = await retenir(page);
        await page.goto('/' + adresse, { waitUntil: 'load' });
        const forme = page.locator(`${zone} .skeleton`);
        await expect(forme.first()).toBeVisible();
        await expect(page.locator(`${zone} .spinner-inline`)).toHaveCount(0);
        await expect(page.locator(`${zone} [role="status"]`)).toHaveText(/^Chargement/);
        if (process.env.INKO_CAPTURE) await page.screenshot({ path: `${process.env.INKO_CAPTURE}/${adresse.split('.')[0]}-1.png` });
        lacher();
        await expect(forme).toHaveCount(0);
        if (process.env.INKO_CAPTURE) { await page.waitForTimeout(800); await page.screenshot({ path: `${process.env.INKO_CAPTURE}/${adresse.split('.')[0]}-2.png` }); }
    });
}

test('fiche : la couverture et le titre tiennent déjà leur place', async ({ page }) => {
    await figer(page, 'dark');
    const lacher = await retenir(page);
    await page.goto('/serie.html?id=ref-0&source=weebcentral', { waitUntil: 'load' });
    const avant = await page.locator('#serieHero').boundingBox();
    const couv = await page.locator('#serieHero .serie-cover').boundingBox();
    lacher();
    await expect(page.locator('#serieHero .serie-title')).toBeVisible();
    const apres = await page.locator('#serieHero').boundingBox();
    expect(Math.abs(apres.height - avant.height)).toBeLessThan(40);
    const vraie = await page.locator('#serieHero .serie-cover').boundingBox();
    expect(Math.abs(vraie.x - couv.x)).toBeLessThan(3);
    expect(Math.abs(vraie.width - couv.width)).toBeLessThan(3);
});

test('« Reprendre » est là dès l’affichage : la barre latérale ne bouge plus', async ({ page }) => {
    await figer(page, 'dark');
    await page.goto('/catalogue.html', { waitUntil: 'networkidle' });
    await expect(page.locator('#btnContinue')).toBeVisible();
    const lacher = await retenir(page);
    await page.goto('/stats.html', { waitUntil: 'load' });
    await expect(page.locator('#btnContinue')).toBeVisible();
    lacher();
});
