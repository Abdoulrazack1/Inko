// ============================================================
// test/e2e/defilement-page.spec.js — en défilement, la page annoncée est
// celle qu'on lit
// ------------------------------------------------------------
// Le suivi reposait sur un IntersectionObserver au seuil 0,3 : dès que le
// haut de la planche SUIVANTE atteignait 30 % de visibilité, elle devenait
// la page courante, alors que la précédente occupait encore le milieu de
// l'écran. Mesuré dans ce même montage (20 planches, fenêtre 1100 × 900),
// en relisant la page annoncée 400 ms après chaque arrêt :
//
//     avant    14 à 15 positions sur 55 annoncent la page suivante, durablement
//     après    aucune erreur durable
//
// Ce n'est pas cosmétique : la page annoncée est celle qu'on SAUVEGARDE, et
// la dernière planche déclenche « chapitre lu » — à la page 19 sur 20.
//
// Aucune source distante : chapitre, liste et planches sont simulés. Le
// service worker est bloqué, sinon il récupère les images sans passer par
// les interceptions.
'use strict';

const { test, expect } = require('@playwright/test');

const NB = 20;
const planche = (h) => `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="${h}"><rect width="800" height="${h}" fill="#456"/></svg>`;

test.use({ viewport: { width: 1100, height: 900 }, serviceWorkers: 'block' });

for (const [nom, hauteur, chemin] of [
    ['planches manga, ouverture en défilement', 1140, 'ouverture'],
    ['planches hautes, bascule page → défilement', 4000, 'bascule'],
]) {
    test(`page annoncée = page lue — ${nom}`, async ({ page }) => {
        test.setTimeout(90_000);
        await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, r => r.fulfill({
            json: { pages: Array.from({ length: NB }, (_, i) => ({ url: `https://planches.invalid/p${i}.svg` })) } }));
        await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, r => r.fulfill({
            json: { results: [{ id: 'c1', chapter: '1' }, { id: 'c2', chapter: '2' }] } }));
        await page.route(/\/api\/.*\/mangas\/m-e2e(\?|$)/, r => r.fulfill({
            json: { id: 'm-e2e', title: 'Défilement', cover: '', coverThumb: '', tags: [], status: 'ongoing' } }));
        await page.route(/\/api\/img\?|planches\.invalid/, r => r.fulfill({ body: planche(hauteur), contentType: 'image/svg+xml' }));

        const prefs = chemin === 'ouverture' ? { readMode: 'scroll' } : {};
        await page.addInitScript((p) => {
            try {
                localStorage.setItem('mh_eula_v2', '1');
                localStorage.setItem('inko_tour_done', '1');
                localStorage.setItem('mh_prefs', JSON.stringify(p));
            } catch (e) { /* stockage indisponible */ }
        }, prefs);

        await page.goto('/chapitre.html?manga=m-e2e&chapter=c1&source=weebcentral', { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.reader-page-img');
        if (chemin === 'bascule') await page.click('[data-mode="scroll"]');
        // `:not(.reader-suite-img)` : depuis la lecture continue, le chapitre
        // SUIVANT est accroché sous le courant dès l'avant-dernière planche.
        // Le compte montait donc à 40 pour un chapitre de 20, et le test
        // tombait sur une fonctionnalité qui marche. Ce qu'on vérifie ici,
        // c'est que le chapitre courant est entièrement posé — pas ce que la
        // lecture continue ajoute ensuite.
        await expect(page.locator('.reader-scroll-wrapper .reader-page-img:not(.reader-suite-img)'))
            .toHaveCount(NB);
        await page.waitForTimeout(1500);
        // Le défilement doux rendrait chaque arrêt dépendant d'une animation.
        await page.addStyleTag({ content: 'html, * { scroll-behavior: auto !important; }' });

        const fausses = [];
        const H = await page.evaluate(() => document.documentElement.scrollHeight);
        const pas = Math.max(60, Math.round(H / 30));
        for (let y = 0; y < H - 900; y += pas) {
            await page.evaluate(v => window.scrollTo(0, v), y);
            await page.waitForTimeout(400);
            const [annonce, lue] = await page.evaluate(() => {
                const milieu = innerHeight / 2;
                const im = [...document.querySelectorAll('.reader-page-img')].find(i => {
                    const b = i.getBoundingClientRect();
                    return b.top <= milieu && b.bottom >= milieu;
                });
                return [+(document.querySelector('.reader-nav-page strong')?.textContent || 0), im ? +im.dataset.page : null];
            });
            if (lue && annonce !== lue) fausses.push(`y=${y} : annoncée ${annonce}, lue ${lue}`);
        }
        expect(fausses, fausses.join('\n')).toEqual([]);
    });
}

for (const mode of ['page', 'double']) test(`du milieu d’un défilement vers « ${mode} », la planche est à l’écran`, async ({ page }) => {
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: Array.from({ length: NB }, (_, i) => ({ url: `https://planches.invalid/p${i}.svg` })) } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'c1', chapter: '1' }, { id: 'c2', chapter: '2' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'm-e2e', title: 'Retour', cover: '', coverThumb: '', tags: [], description: 'Un résumé. '.repeat(80) } }));
    await page.route(/\/api\/img\?|planches\.invalid/, (r) => r.fulfill({ body: planche(1140), contentType: 'image/svg+xml' }));
    await page.addInitScript(() => { for (const [k, v] of [['mh_eula_v2', '1'], ['inko_tour_done', '1'], ['mh_prefs', '{"readMode":"scroll"}']]) localStorage.setItem(k, v); });
    await page.goto('/chapitre.html?manga=m-e2e&chapter=c1&source=weebcentral', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.reader-scroll-wrapper .reader-page-img').first()).toHaveClass(/loaded/);
    await page.waitForTimeout(1000);
    await page.mouse.move(500, 450);
    for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 700); await page.waitForTimeout(150); }
    await page.waitForTimeout(600);
    await page.click(`[data-mode="${mode}"]`);
    const badge = page.locator('.page-counter-badge');
    await expect(badge).toContainText(mode === 'page' ? /^Page (?!1 )\d+/ : /^Pages (?!1–)\d+–\d+/);
    await expect(page.locator('.reader-page-img').first()).toBeInViewport({ ratio: .5 });
});

test('touche Fin maintenue : le chapitre survolé n’est pas marqué lu, et la cascade s’arrête', async ({ page }) => {
    const lus = [];
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: Array.from({ length: NB }, (_, i) => ({ url: `https://planches.invalid/p${i}.svg` })) } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: [1, 2, 3, 4, 5].map((n) => ({ id: 'c' + n, chapter: String(n) })) } }));
    await page.route(/\/api\/.*\/mangas\/m-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'm-e2e', title: 'Cascade', cover: '', coverThumb: '', tags: [] } }));
    await page.route(/\/api\/img\?|planches\.invalid/, (r) => r.fulfill({ body: planche(1140), contentType: 'image/svg+xml' }));
    page.on('request', (r) => { if (r.method() !== 'GET' && /\/me\/(read|events|chapters)/.test(r.url())) lus.push(r.url() + ' ' + (r.postData() || '')); });
    await page.addInitScript(() => { for (const [k, v] of [['mh_eula_v2', '1'], ['inko_tour_done', '1'], ['mh_prefs', '{"readMode":"scroll"}']]) localStorage.setItem(k, v); });
    await page.goto('/chapitre.html?manga=m-e2e&chapter=c1&source=weebcentral', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.reader-scroll-wrapper .reader-page-img').first()).toHaveClass(/loaded/);
    for (let i = 0; i < 60; i++) { await page.keyboard.down('End'); await page.waitForTimeout(80); }
    await page.keyboard.up('End');
    expect(new URL(page.url()).searchParams.get('chapter')).toBe('c2');
    await expect.poll(() => lus.some((l) => /"c1"|\/c1\b/.test(l))).toBe(true);
    expect(lus.filter((l) => /"c[2-5]"|\/c[2-5]\b/.test(l))).toEqual([]);
});

for (const [source, touche] of [['gallica', 'ArrowRight'], ['weebcentral', 'ArrowLeft']]) test(`${source} : ${touche} mène à la page suivante`, async ({ page }) => {
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: Array.from({ length: NB }, (_, i) => ({ url: `https://planches.invalid/p${i}.svg` })) } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'c1', chapter: '1' }, { id: 'c2', chapter: '2' }] } }));
    await page.route(/\/api\/.*\/mangas\/sens-[a-z]+(\?|$)/, (r) => r.fulfill({ json: { id: 'sens-' + source, title: 'Sens', cover: '', coverThumb: '', tags: [] } }));
    await page.route(/\/api\/img\?|planches\.invalid/, (r) => r.fulfill({ body: planche(1140), contentType: 'image/svg+xml' }));
    await page.addInitScript(() => { for (const [k, v] of [['mh_eula_v2', '1'], ['inko_tour_done', '1'], ['mh_prefs', '{"readMode":"page"}']]) localStorage.setItem(k, v); });
    await page.goto(`/chapitre.html?manga=sens-${source}&chapter=c1&source=${source}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.reader-page-img').first()).toHaveClass(/loaded/);
    await page.keyboard.press(touche);
    await expect(page.locator('.page-counter-badge strong').first()).toHaveText('2');
});

// « Reprendre la lecture », près de l'horloge, passe ici avant de connaître les sources.
test('un livre (Gutenberg, OPDS) ouvert dans le lecteur de mangas passe au lecteur de romans', async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('mh_eula_v2', '1'); localStorage.setItem('inko_tour_done', '1'); });
    await page.route('**/api/sources/gutenberg/**', (r) => r.fulfill({ status: 404, json: { error: 'rien' } }));
    await page.goto('/chapitre.html?manga=gutenberg-1&chapter=gutenberg-1%3A1&source=gutenberg', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/lecture\.html\?manga=gutenberg-1&/);
});
