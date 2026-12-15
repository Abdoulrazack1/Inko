// DS-03 : une couverture qui tombe garde sa place, montre un dessin, puis
// revient d'elle-même quand l'adresse répond de nouveau.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const COUVERTURE = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'web', 'assets', 'img', 'icon-192.png'));

for (const [nom, width, height] of [['téléphone', 390, 844], ['bureau', 1280, 800]]) test('couverture en panne puis rétablie : ' + nom, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await passerPremierLancement(page, { consentement: true });
    const favs = Array.from({ length: 12 }, (_, i) => ({
        mangaId: 'c' + i, title: 'Titre ' + i, source: 'mangadex', status: 'reading',
        cover: 'https://uploads.mangadex.org/covers/essai-' + i + '.jpg',
    }));
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: favs }));
    let enPanne = true;
    await page.route('**/api/img**', (r) => (enPanne
        ? r.fulfill({ status: 502, headers: { 'Cache-Control': 'no-store' }, body: '' })
        : r.fulfill({ status: 200, contentType: 'image/png', headers: { 'Cache-Control': 'no-store' }, body: COUVERTURE })));
    await page.addInitScript(() => {
        // @ts-ignore
        window.__cls = 0;
        new PerformanceObserver((l) => {
            // @ts-ignore
            for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
        }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto('/bibliotheque.html');

    const carte = page.locator('[data-manga-id="c0"] img').first();
    // Le dessin de secours, dans la case réservée : pas de case cassée.
    await expect(carte).toHaveAttribute('src', /^data:image\/svg/);
    const boite = await carte.boundingBox();
    expect(boite && boite.height).toBeGreaterThan(boite ? boite.width : 0);
    // Une case vide ne doit pas repousser la page en échouant.
    // @ts-ignore
    expect(await page.evaluate(() => window.__cls)).toBeLessThan(0.1);

    // Le réseau revient : la vraie couverture reprend sa place, même taille.
    enPanne = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(carte).toHaveAttribute('src', /\/api\/img/);
    await expect.poll(() => carte.evaluate((i) => /** @type {HTMLImageElement} */ (i).naturalWidth)).toBe(192);
    expect(await carte.boundingBox()).toEqual(boite);
    await expect(carte).not.toHaveClass(/img-echec/);
});

test('une source morte n’est pas martelée : deux essais au plus', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [{
        mangaId: 'm0', title: 'Morte', source: 'mangadex', status: 'reading',
        cover: 'https://uploads.mangadex.org/covers/morte.jpg',
    }] }));
    let appels = 0; const journal = [];
    await page.route('**/api/img**', (r) => { appels++; journal.push(Date.now() + ' ' + r.request().url().slice(-40)); return r.fulfill({ status: 502, body: '' }); });
    await page.goto('/bibliotheque.html');
    const img = page.locator('[data-manga-id="m0"] img').first();
    await expect(img).toHaveAttribute('src', /^data:image\/svg/);
    // La bibliothèque se redessine une fois (cache, puis réseau) : on compte
    // à partir de la carte qui reste.
    await page.waitForTimeout(1500);
    const premiers = appels;
    // L'essai différé (8 s), puis trois retours du réseau : un seul compte.
    await page.waitForTimeout(8000);
    for (let i = 0; i < 3; i++) await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForTimeout(500);
    expect(appels - premiers, journal.join('\n')).toBe(2);
    await expect(img).toHaveAttribute('data-essais', '2');
    await expect(img).toHaveAttribute('src', /^data:image\/svg/);
});
