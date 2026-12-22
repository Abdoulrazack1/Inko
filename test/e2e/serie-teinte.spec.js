// UXD-09 : le haut de la fiche prend la teinte de la couverture, le texte reste lisible.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { pireContraste } = require('../helpers/fond-reel');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

for (const theme of ['light', 'dark']) test(`deux couvertures, deux teintes (${theme})`, async ({ page }) => {
    await figer(page, theme);
    const teintes = [];
    for (const n of [0, 1]) {
        // Les données figées rendent toujours la même série : c'est sa couverture qui change.
        if (n) await page.route(/\/api\/img\?|\.invalid\//, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#2f7d4a"/></svg>' }));
        await page.goto(`/serie.html?id=ref-0&source=weebcentral`, { waitUntil: 'load' });
        const hero = page.locator('#serieHero');
        await expect(hero).toHaveClass(/teintee/);
        teintes.push(await hero.evaluate((e) => +getComputedStyle(e).getPropertyValue('--teinte-h')));
        const ratio = await pireContraste(page, '.serie-desc-short');
        expect(ratio, `série ${n}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(Math.abs(teintes[0] - teintes[1])).toBeGreaterThan(40);
});

test('une couverture toute blanche : le texte de la fiche se lit, sur PC, tablette et téléphone', async ({ page }) => {
    await figer(page, 'light');
    await page.route(/\/api\/img\?|\.invalid\//, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#fff"/></svg>' }));
    for (const [width, height] of [[1280, 800], [768, 1024], [390, 844]]) {
        await page.setViewportSize({ width, height });
        await page.goto('/serie.html?id=ref-0&source=weebcentral', { waitUntil: 'load' });
        await expect(page.locator('.btn-reprise')).toBeVisible();
        // Un titre et un résumé assez longs pour aller au bout de leur place.
        await page.evaluate(() => { document.querySelector('.serie-title').textContent = 'Un titre assez long pour prendre toute la largeur du bloc'; document.querySelector('.serie-desc-short').textContent = 'Un résumé qui remplit ses lignes jusqu’au bout. '.repeat(8); });
        await page.waitForTimeout(300);
        for (const sel of ['.serie-title', '.serie-meta-row', '.serie-desc-short']) {
            expect(await pireContraste(page, sel), `${sel} en ${width} px`).toBeGreaterThanOrEqual(4.5);
        }
    }
});

test('contraste élevé : le fond reste uni', async ({ page }) => {
    await figer(page, 'contrast');
    await page.goto('/serie.html?id=ref-0&source=weebcentral', { waitUntil: 'load' });
    await expect(page.locator('.btn-reprise')).toBeVisible();
    await expect(page.locator('#serieHero > .decor > img')).toBeHidden();
    expect(await page.locator('#serieHero > .decor').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(0, 0, 0)');
});

test('les menus du bloc gardent les couleurs du thème, et passent devant les onglets', async ({ page }) => {
    await figer(page, 'light');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/serie.html?id=ref-0&source=weebcentral', { waitUntil: 'load' });
    await page.locator('#btnMore').click();
    const entree = page.locator('#moreMenu .serie-pop-item:visible').last();
    await expect(entree).toBeVisible();
    // L'encre du thème clair, pas le blanc du bloc.
    expect(await entree.evaluate((e) => getComputedStyle(e).color)).toBe(await page.evaluate(() => { const d = document.createElement('i'); d.style.color = 'var(--text)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; }));
    // La dernière entrée descend sur les onglets : c'est elle qui reçoit le clic.
    expect(await entree.evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })).toBe(true);
});

test('accueil : sur PC, la grande reprise prend la teinte de sa couverture', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const theme of ['dark', 'light']) {
        await figer(page, theme);
        await page.goto('/accueil.html', { waitUntil: 'load' });
        const bloc = page.locator('.rep-une');
        await expect(bloc).toHaveClass(/teintee/);
        expect(await bloc.evaluate((l) => getComputedStyle(l.querySelector('.decor'), '::after').backgroundImage), theme).toContain('oklch');
    }
});
