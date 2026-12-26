// La feuille du téléphone suit le doigt : fermée d'un geste, ouverte plus haut
// d'un autre, et son contenu défile sans jamais la fermer par erreur.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', locale: 'fr-FR', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function ouvrir(page) {
    await figer(page, 'light');
    await page.goto('/stats.html', { waitUntil: 'load' });
    await page.evaluate(() => {
        const c = document.createElement('div');
        c.innerHTML = Array.from({ length: 60 }, (_, i) => `<p>Ligne ${i}</p>`).join('');
        /** @type {any} */ (window).MH.feuille({ titre: 'Essai', hauteur: 'filtres', contenu: c });
    });
    await expect(page.locator('.mh-feuille.ouverte')).toBeVisible();
    await page.waitForTimeout(400);
}

/** Un vrai geste du navigateur : `pas` déplacements, puis on lève. */
async function geste(page, x, y, dy, { pas = 10, delai = 16, lever = true } = {}) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= pas; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (dy * i) / pas }] });
        await page.waitForTimeout(delai);
    }
    if (lever) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    return cdp;
}
const haut = (page) => page.locator('.mh-feuille').evaluate((f) => Math.round(f.getBoundingClientRect().top));

test('la feuille reste sous le doigt, le voile s’éclaircit, puis elle se ferme', async ({ page }) => {
    await ouvrir(page);
    const avant = await haut(page);
    const cdp = await geste(page, 195, avant + 10, 200, { lever: false });
    expect(Math.abs((await haut(page)) - avant - 200)).toBeLessThanOrEqual(20);
    expect(Number(await page.locator('.mh-feuille-fond').evaluate((e) => getComputedStyle(e).opacity))).toBeLessThan(0.85);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('.mh-feuille')).toHaveCount(0);
});

test('tirée vers le haut elle s’agrandit ; vers le bas elle revient avant de se fermer', async ({ page }) => {
    await ouvrir(page);
    const avant = await haut(page);
    await geste(page, 195, avant + 10, -140);
    await expect.poll(() => haut(page)).toBeLessThan(80);
    await geste(page, 195, (await haut(page)) + 10, 160);
    await expect.poll(() => haut(page)).toBe(avant);
    await expect(page.locator('.mh-feuille')).toBeVisible();
    await page.locator('.mh-feuille-poignee').tap();
    await expect.poll(() => haut(page)).toBeLessThan(80);
});

test('le contenu défile ; tiré depuis son début, il emporte la feuille', async ({ page }) => {
    await ouvrir(page);
    const corps = page.locator('.mh-feuille-corps');
    await geste(page, 195, 600, -200);
    expect(await corps.evaluate((c) => c.scrollTop)).toBeGreaterThan(100);
    await corps.evaluate((c) => { c.scrollTop = 300; });
    await geste(page, 195, 400, 150);
    await expect(page.locator('.mh-feuille.ouverte')).toBeVisible();
    await page.waitForTimeout(500);
    await corps.evaluate((c) => { c.scrollTop = 0; });
    await geste(page, 195, 400, 220);
    await expect(page.locator('.mh-feuille')).toHaveCount(0);
});

test('un contenu court prend sa hauteur, et grandit jusqu’au cran si on l’allonge', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/stats.html', { waitUntil: 'load' });
    await page.evaluate(() => {
        const c = document.createElement('div');
        c.innerHTML = '<p>Une ligne</p>';
        const w = /** @type {any} */ (window);
        w.f = w.MH.feuille({ titre: 'Court', hauteur: 'edition', contenu: c, actions: [{ libelle: 'Fermer', onClick: () => {} }] });
    });
    await expect(page.locator('.mh-feuille.ouverte')).toBeVisible();
    await expect.poll(() => haut(page)).toBeGreaterThan(550);
    expect(await page.locator('.mh-feuille').evaluate((f) => getComputedStyle(f).backgroundColor)).not.toMatch(/rgba|\/ 0/);   // un fond plein
    await page.evaluate(() => { /** @type {any} */ (window).f.corps.innerHTML = '<p>Ligne</p>'.repeat(80); });
    await expect.poll(() => haut(page)).toBeLessThanOrEqual(0);
    expect(await page.locator('.mh-feuille-corps').evaluate((c) => c.scrollHeight > c.clientHeight)).toBe(true);
});

// MOB-36 : le voile d'une feuille recouvrait la confirmation et « Annuler ».
test('un message et « Annuler » restent devant une feuille ouverte, et se touchent', async ({ page }) => {
    await ouvrir(page);
    await page.evaluate(() => {
        const MH = /** @type {any} */ (window).MH;
        MH.toast('Rangé dans la liste');
        MH.annuler('Retiré de la liste', { surAnnulation: () => { document.body.dataset.annule = 'oui'; } });
    });
    const devant = (sel) => page.locator(sel).evaluate((e) => {
        const r = e.getBoundingClientRect();
        const vu = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!vu && (e.contains(vu) || vu.contains(e) && vu !== document.body && vu !== document.documentElement);
    });
    await expect(page.locator('#mh-toasts > *').first()).toBeVisible();
    await expect.poll(() => devant('.undo-bar .undo-bar-action')).toBe(true);
    // Le message ne recouvre ni la feuille ni la barre « Annuler ».
    const haute = await page.locator('.undo-bar').evaluate((e) => e.getBoundingClientRect().bottom);
    expect(haute).toBeLessThan(300);
    await page.locator('.undo-bar .undo-bar-action').click();
    await expect(page.locator('body')).toHaveAttribute('data-annule', 'oui');
    await expect(page.locator('.mh-feuille')).toBeVisible();
});
