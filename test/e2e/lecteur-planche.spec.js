// LEC-01 et LEC-03 : des planches qui ne viennent pas, et le menu d'une planche.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true });
const planche = (c) => `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000"><rect width="700" height="1000" fill="${c}"/></svg>`;

async function ouvrir(page, etat) {
    const pages = (id) => ({ pages: Array.from({ length: 4 }, (_, i) => ({ url: `https://${id}.invalid/${i + 1}.jpg` })) });
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: pages(/secours/.test(r.request().url()) ? 'ailleurs' : 'ici') }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: [{ id: /secours/.test(r.request().url()) ? 'secours-1' : 'c1', chapter: '1' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-pl(\?|$)/, (r) => r.fulfill({ json: { id: 'm-pl', title: 'Série planche', tags: [], langs: [], cover: '' } }));
    await page.route(/\.invalid/, (r) => {
        const u = decodeURIComponent(r.request().url());
        if (/ici\.invalid/.test(u) && etat.panne) return r.fulfill({ status: 404, body: '' });
        return r.fulfill({ body: planche(/ailleurs/.test(u) ? '#8cf' : '#fff'), contentType: 'image/svg+xml' });
    });
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    await page.goto('/chapitre.html?manga=m-pl&chapter=c1&source=weebcentral&page=1', { waitUntil: 'domcontentloaded' });
    await page.locator('[data-mode="scroll"]').first().waitFor({ state: 'attached' });
}

test('réessayer toutes les planches manquantes, puis passer par une autre source', async ({ page }) => {
    test.setTimeout(90000);
    const etat = { panne: true };
    await ouvrir(page, etat);
    await page.evaluate(() => window.setMode?.('scroll') || document.querySelector('[data-mode="scroll"]').click());
    const blocs = page.locator('.reader-img-fail');
    await expect.poll(() => blocs.count()).toBeGreaterThan(1);
    await expect(blocs.first().locator('[data-echec="tout"]')).toBeVisible();
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // Une autre source a ce chapitre.
    await page.evaluate(() => { window.MH.sourceSecours.chercher = async () => ({ source: 's2', nomSource: 'Secours', pages: [1, 2, 3].map((n) => ({ url: `https://ailleurs.invalid/${n}.jpg` })) }); });
    await blocs.first().locator('[data-echec="ailleurs"]').click();
    await expect(page.locator('#bandeauSecours')).toContainText('Secours');
    await expect(blocs).toHaveCount(0);
    await expect.poll(() => page.locator('.reader-page-img.loaded').count()).toBeGreaterThan(0);
    expect(new URL(page.url()).searchParams.get('source')).toBe('weebcentral');

    // La source d'origine revient : un seul bouton pour toutes.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect.poll(() => blocs.count()).toBeGreaterThan(1);
    etat.panne = false;
    await blocs.first().locator('[data-echec="tout"]').click();
    await expect(blocs).toHaveCount(0);
    await expect(page.locator('.reader-page-img.loaded').first()).toBeVisible();
});

test('appui long : le menu de la planche, sans tourner la page', async ({ page }) => {
    await ouvrir(page, { panne: false });
    await page.locator('[data-mode="page"]').first().evaluate((b) => b.click());
    const img = page.locator('.reader-page-img').first();
    await expect(img).toHaveClass(/loaded/);
    const b = await img.boundingBox(), x = b.x + b.width - 30, y = Math.max(b.y, 0) + 200;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    const menu = page.locator('#menuPlanche');
    await expect(menu).toBeVisible();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(400);
    await expect(menu).toBeVisible();
    expect(await page.evaluate(() => { const r = document.getElementById('menuPlanche').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })).toBe(true);
    await expect(page.locator('.page-counter-badge')).toContainText(/1\s*\/\s*4/);

    const [fichier] = await Promise.all([page.waitForEvent('download'), menu.getByRole('menuitem', { name: 'Enregistrer l’image' }).click()]);
    expect(fichier.suggestedFilename()).toMatch(/^Série planche - 1 - 001\./);

    // Au clavier : Maj+F10 ouvre, Échap ferme.
    await page.evaluate(() => /** @type {any} */ (document.activeElement)?.blur());
    await page.keyboard.press('Shift+F10');
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
});

// La planche arrivait après la barre de pages et la repoussait de 200 px.
test('une planche lente garde sa place : rien ne saute quand elle arrive', async ({ page }) => {
    await figer(page, 'dark');
    let lacher = () => {};
    const attente = new Promise((r) => { lacher = () => r(null); });
    await page.route(/\/api\/img/, async (r) => { await attente; await r.fallback(); });
    await page.goto('/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1', { waitUntil: 'domcontentloaded' });
    const barre = page.locator('.reader-navigation');
    await expect(barre).toBeVisible();
    await expect(page.locator('.reader-page-img').first()).toBeAttached();
    const avant = (await barre.boundingBox())?.y || 0;
    lacher();
    await expect(page.locator('.reader-page-img.loaded').first()).toBeVisible();
    await page.waitForTimeout(400);
    const apres = (await barre.boundingBox())?.y || 0;
    expect(Math.abs(apres - avant)).toBeLessThan(20);
});

// « Largeur » montrait la page à la taille de « Hauteur », et la seconde moitié
// d'une double page découpée sortait de l'écran.
test('« Largeur » remplit la colonne, et « Découper » montre une moitié puis l’autre', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await ouvrir(page, { panne: false });
    const double = '<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="1000"><rect width="700" height="1000" fill="#f00"/><rect x="700" width="700" height="1000" fill="#00f"/></svg>';
    const img = page.locator('.paged .reader-page-img').first();
    const taille = async () => { const b = await img.boundingBox(); return b && { x: Math.round(b.x), l: Math.round(b.width), h: Math.round(b.height) }; };
    const regler = async (prefs) => {
        await page.evaluate((p) => { for (const [k, v] of Object.entries(p)) window.Storage.setPref(k, v); }, prefs);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(img).toHaveClass(/loaded/);
    };
    await regler({ readMode: 'page', reader_fit: 'width', reader_autoDouble: '0' });
    await expect.poll(taille).toMatchObject({ l: 1100, h: 1571 });

    await page.route(/ici\.invalid/, (r) => r.fulfill({ body: double, contentType: 'image/svg+xml' }));
    await regler({ reader_fit: 'height', reader_decouper: '1' });
    const enveloppe = page.locator('.reader-page-wrapper.mh-demi');
    await expect(enveloppe).toBeVisible();
    const couleur = async () => { const b = await img.boundingBox(); const t = await page.screenshot({ clip: { x: b.x + 8, y: Math.max(b.y, 0) + 200, width: b.width - 16, height: 4 } });
        return page.evaluate(async (s) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = 1; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, i.width, 1).data; const n = (k) => { let t = 0; for (let j = k; j < d.length; j += 4) if (d[j] > 200) t++; return Math.round(t / i.width * 10) / 10; }; return { rouge: n(0), bleu: n(2) }; }, t.toString('base64')); };
    const moities = [];
    for (let k = 0; k < 2; k++) {
        await page.waitForTimeout(500);
        const t = await taille();
        expect(t.h / t.l).toBeCloseTo(1000 / 700, 1);
        expect(t.x).toBeGreaterThanOrEqual(0);
        moities.push(await couleur());
        if (!k) { const avant = await enveloppe.getAttribute('data-demi'); await page.evaluate(() => window.navStep(1)); await expect(enveloppe).not.toHaveAttribute('data-demi', String(avant)); }
    }
    expect(moities.sort((a, b) => a.rouge - b.rouge)).toEqual([{ rouge: 0, bleu: 1 }, { rouge: 1, bleu: 0 }]);
});
