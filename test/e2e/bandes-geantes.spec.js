// ============================================================
// test/e2e/bandes-geantes.spec.js — LEC-11 : les bandes de webtoon très
// hautes se lisent en défilement, sans faire gonfler la mémoire
// ------------------------------------------------------------
// Avant : une bande de 800 × 16 000 px était bornée à 88 % de l'écran en
// hauteur, donc affichée en 40 × 792 px. Et chaque bande chargée restait
// décodée entière (51 Mo pour celle-ci), jusqu'à vingt à la fois.
//
// Aucune source distante : chapitre, liste et planches sont simulés.
'use strict';

const { test, expect } = require('@playwright/test');

const NB = 6;
const bande = (h) => `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="${h}"><rect width="800" height="${h}" fill="#456"/></svg>`;

test.use({ viewport: { width: 1100, height: 900 }, serviceWorkers: 'block' });

async function ouvrir(page, hauteur) {
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, r => r.fulfill({
        json: { pages: Array.from({ length: NB }, (_, i) => ({ url: `https://planches.invalid/b${i}.svg` })) } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, r => r.fulfill({ json: { results: [{ id: 'c1', chapter: '1' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-e2e(\?|$)/, r => r.fulfill({
        json: { id: 'm-e2e', title: 'Bandes', cover: '', coverThumb: '', tags: [], status: 'ongoing' } }));
    // La position de lecture n'est ni lue ni écrite en base : une exécution
    // précédente (autre groupe de la CI) ferait sinon reprendre à la page 5.
    await page.route(/\/api\/me\/progress/, r => r.fulfill({ json: r.request().method() === 'GET' ? {} : { ok: true } }));
    await page.route(/\/api\/img\?|planches\.invalid/, r => r.fulfill({ body: bande(hauteur), contentType: 'image/svg+xml' }));
    await page.addInitScript(() => {
        try {
            localStorage.setItem('mh_eula_v2', '1');
            localStorage.setItem('inko_tour_done', '1');
            localStorage.setItem('mh_prefs', JSON.stringify({ readMode: 'scroll' }));
        } catch (e) { /* stockage indisponible */ }
    });
    // `page=1` : la base de test est partagée, et une autre spec (ou un essai
    // précédent) peut avoir enregistré une position sur ce chapitre. Sans
    // page explicite, le lecteur y reprenait, au bas de la 5e bande.
    await page.goto('/chapitre.html?manga=m-e2e&chapter=c1&source=weebcentral&page=1', { waitUntil: 'domcontentloaded' });
    await page.addStyleTag({ content: 'html, * { scroll-behavior: auto !important; }' });
}
const pageAnnoncee = (page) => page.locator('.reader-nav-page strong').first();
const tuilesDessinees = (page) => page.evaluate(() => [...document.querySelectorAll('.reader-tuile')]
    .filter(c => c.width > 0).map(c => [+c.closest('.reader-bande').dataset.page, +c.dataset.y]));

test('une bande géante prend la largeur de la colonne, et seules les tuiles proches sont dessinées', async ({ page }) => {
    await ouvrir(page, 16000);
    const premiere = page.locator('.reader-scroll-wrapper > .reader-page-img').first();
    await expect(premiere).toHaveClass(/reader-bande/);
    const b = await premiere.boundingBox();
    expect(b.width).toBeGreaterThan(700);
    expect(Math.abs(b.height - b.width * 20)).toBeLessThan(4);
    // 16 000 px en tuiles de 2 048 : 8 toiles, qui gardent leur place vides.
    await expect(premiere.locator('canvas.reader-tuile')).toHaveCount(8);
    await expect.poll(async () => (await tuilesDessinees(page)).length).toBeGreaterThan(0);
    expect((await tuilesDessinees(page))[0]).toEqual([1, 0]);
    // Aucune image entière ne reste décodée derrière une bande.
    expect(await page.locator('.reader-scroll-wrapper > img.reader-page-img[src].loaded.reader-page-haute').count()).toBe(0);

    // Au milieu de la 2e bande : on y lit bien la page 2, et seules les
    // tuiles autour de l'écran sont dessinées.
    const y2 = await page.evaluate(() => {
        const p2 = document.querySelector('.reader-page-img[data-page="2"]');
        return p2.getBoundingClientRect().top + scrollY + p2.getBoundingClientRect().height / 2;
    });
    await page.evaluate((y) => window.scrollTo(0, y), y2);
    await expect(pageAnnoncee(page)).toHaveText('2');
    await expect.poll(async () => (await tuilesDessinees(page)).every(([p]) => p === 2)).toBe(true);
    expect((await tuilesDessinees(page)).length).toBeLessThanOrEqual(4);

    // Retour en haut : la première tuile est redessinée.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(async () => (await tuilesDessinees(page)).some(([p, y]) => p === 1 && y === 0)).toBe(true);
    await expect(pageAnnoncee(page)).toHaveText('1');
});

test('une bande haute mais courte reste une seule image, en pleine largeur', async ({ page }) => {
    await ouvrir(page, 3000);
    const premiere = page.locator('.reader-scroll-wrapper > .reader-page-img').first();
    await expect(premiere).toHaveClass(/loaded/);
    await expect(premiere).toHaveClass(/reader-page-haute/);
    expect(await premiere.evaluate(el => el.tagName)).toBe('IMG');
    const b = await premiere.boundingBox();
    expect(b.width).toBeGreaterThan(700);
    expect(Math.abs(b.height - b.width * 3.75)).toBeLessThan(4);
});
