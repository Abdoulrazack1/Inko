// LEC-04 : le tiroir des chapitres du lecteur d’images — tous les chapitres
// sur le côté, ce qui est lu, un filtre par numéro. Série simulée.
const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: 'block' });
const planche = `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000"><rect width="700" height="1000" fill="#eee"/></svg>`;
const CHAPITRES = Array.from({ length: 30 }, (_, i) => ({ id: 'tc' + (i + 1), chapter: String(i + 1), title: i === 11 ? 'La forêt' : '' }));

for (const [nom, width, height] of [['téléphone', 390, 844], ['bureau', 1280, 800]]) test('ouvrir le tiroir, filtrer et changer de chapitre : ' + nom, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: [{ url: 'https://tc.invalid/1.jpg' }, { url: 'https://tc.invalid/2.jpg' }] } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: CHAPITRES } }));
    await page.route(/\/api\/.*\/mangas\/m-tc(\?|$)/, (r) => r.fulfill({ json: { id: 'm-tc', title: 'Série tiroir', tags: [], langs: [], cover: '' } }));
    await page.route(/\/api\/me\/read-chapters/, (r) => r.fulfill({ json: { 'm-tc': [{ chapterId: 'tc1' }, { chapterId: 'tc2' }, { chapterId: 'tc3' }] } }));
    await page.route(/\.invalid/, (r) => r.fulfill({ body: planche, contentType: 'image/svg+xml' }));
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    await page.goto('/chapitre.html?manga=m-tc&chapter=tc15&source=weebcentral', { waitUntil: 'domcontentloaded' });

    const bouton = page.locator('#btnChapTiroir');
    await bouton.click();
    const tiroir = page.locator('#readerTiroir');
    await expect(tiroir).toBeVisible();
    await expect(bouton).toHaveAttribute('aria-expanded', 'true');
    await expect(tiroir.locator('#rtTitre')).toHaveText('Chapitres · 3 lus sur 30');
    await expect(tiroir.locator('.reader-tiroir-item')).toHaveCount(30);
    await expect(tiroir.locator('[aria-current="page"] .rt-num')).toHaveText(/15$/);
    await expect(tiroir.locator('.reader-tiroir-item.lu')).toHaveCount(3);
    await expect(tiroir.locator('.reader-tiroir-item').first().locator('.rt-num')).toHaveText(/30$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // Les touches du lecteur ne partent pas pendant qu’on tape dans le filtre.
    await tiroir.locator('#rtFiltre').fill('2');
    await expect(tiroir.locator('.reader-tiroir-item')).toHaveCount(11);   // 2, puis 20 à 29
    await expect(page.locator('#readerTiroir')).toBeVisible();
    await tiroir.locator('#rtFiltre').fill('foret');
    await expect(tiroir.locator('.reader-tiroir-item')).toHaveCount(1);
    await expect(tiroir.locator('.rt-titre')).toHaveText('La forêt');

    // Échap referme, C rouvre, Entrée ouvre le premier chapitre trouvé.
    await page.keyboard.press('Escape');
    await expect(tiroir).toHaveCount(0);
    await expect(bouton).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('c');
    await expect(page.locator('#readerTiroir')).toBeVisible();
    await page.locator('#rtFiltre').fill('12');
    await page.locator('#rtFiltre').press('Enter');
    await expect(page).toHaveURL(/chapter=tc12/);
});

test('un chapitre absent de la liste ne prend pas le nom du dernier', async ({ page }) => {
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: [{ url: 'https://tc.invalid/1.jpg' }] } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: CHAPITRES } }));
    await page.route(/\/api\/.*\/mangas\/m-tc(\?|$)/, (r) => r.fulfill({ json: { id: 'm-tc', title: 'Série tiroir', tags: [], langs: [], cover: '' } }));
    await page.route(/\.invalid/, (r) => r.fulfill({ body: planche, contentType: 'image/svg+xml' }));
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    await page.goto('/chapitre.html?manga=m-tc&chapter=retire&source=weebcentral', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#chapSelect option:checked')).toHaveText('Chapitre hors de la liste');
    await expect(page.locator('#chapSelect')).toHaveValue('retire');
});
