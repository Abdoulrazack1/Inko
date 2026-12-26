// UXD-68 : les filtres du catalogue tiennent sur une rangée, au-dessus des couvertures.
// Au téléphone (UXD-41), les mêmes sont dépliés dans une feuille.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const GENRES = ['Action', 'Aventure', 'Comédie', 'Drame', 'Fantasy', 'Historique', 'Horreur', 'Isekai', 'Mystère', 'Psychologique', 'Romance', 'Science-fiction', 'Sport', 'Thriller', 'Tragédie'];
async function ouvrir(page, width, height) {
    await page.setViewportSize({ width, height });
    await figer(page, 'light');
    await page.route(/\/tags/, (r) => r.fulfill({ json: GENRES.map((name) => ({ id: name.toLowerCase(), name, group: 'genre' })) }));
    await page.goto('/catalogue.html', { waitUntil: 'load' });
    await expect(page.locator('#resultsGrid .manga-card').first()).toBeVisible();
}

test('une rangée de filtres, chacun ouvre ses choix et dit ce qu’il retient', async ({ page }) => {
    await ouvrir(page, 1440, 900);
    // Les couvertures ont toute la largeur, haut dans la page.
    await expect.poll(() => page.locator('#resultsGrid .manga-card').evaluateAll((l) => l.filter((c) => /** @type {HTMLElement} */ (c).offsetTop === /** @type {HTMLElement} */ (l[0]).offsetTop).length)).toBeGreaterThanOrEqual(6);
    expect((await page.locator('#resultsGrid').boundingBox()).y).toBeLessThan(320);

    const genres = page.getByRole('button', { name: /^Genres/ }), statut = page.getByRole('button', { name: /^Statut/ });
    await genres.click();
    await expect(genres).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#filterGenreSearch')).toBeFocused();
    await expect(page.locator('#filterGenres .filter-tag:visible')).toHaveCount(GENRES.length);
    await page.locator('#filterGenreSearch').fill('fanta');
    await expect(page.locator('#filterGenres .filter-tag:visible')).toHaveCount(1);
    await page.locator('#filterGenreSearch').fill('');
    await page.getByRole('button', { name: 'Fantasy' }).click();
    await expect(genres).toHaveText('GenresFantasy');
    // Un second genre, écarté : trois états, au clavier, sans perdre sa place.
    const romance = page.locator('#filterGenres [data-tag="romance"]');
    await romance.press('Enter');
    await romance.press('Enter');
    await expect(romance).toBeFocused();
    await expect(romance).toHaveAccessibleName('Écarté : − Romance');
    await expect(genres).toHaveText('Genres2');

    // Un seul filtre ouvert à la fois ; Échap referme et rend la main.
    await statut.click();
    await expect(genres).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('button', { name: 'En cours', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(statut).toBeFocused();
    await expect(statut).toHaveText('StatutEn cours');
    // La source choisie reste marquée quand un filtre est posé.
    await expect(page.locator('#sourceBar .quick-filter-btn.active')).toHaveCount(1);

    // Chaque filtre se retire d'un clic, ou tous ensemble.
    const actifs = page.locator('#filterSummary');
    await expect(actifs.locator('.filter-active-chip')).toHaveText(['Fantasy', 'sans Romance', 'En cours']);
    await actifs.getByRole('button', { name: 'Retirer le filtre Fantasy' }).click();
    await expect(genres).toHaveText('Genressans Romance');
    await actifs.getByRole('button', { name: 'Tout effacer' }).click();
    await expect(actifs).toBeHidden();
    await expect(genres).toHaveText('Genres');

    // Titre, champ et « Lecture aléatoire » sur une rangée.
    const milieu = async (s) => { const b = await page.locator(s).boundingBox(); return b.y + b.height / 2; };
    expect(Math.abs(await milieu('#catSearch') - await milieu('#btnRandom'))).toBeLessThan(6);
    expect(Math.abs(await milieu('#catSearch') - await milieu('.catalogue-title'))).toBeLessThan(6);
});

test('un panneau près du bord reste dans la page, et un clic ailleurs le ferme', async ({ page }) => {
    await ouvrir(page, 960, 700);
    const boutons = page.locator('.filtre-ouvre:visible');
    for (let i = 0; i < await boutons.count(); i++) {
        await boutons.nth(i).click();
        const p = await page.locator('.filter-section.ouvert > .filter-corps').boundingBox();
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x + p.width).toBeLessThanOrEqual(960);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.mouse.click(700, 690);
    await expect(page.locator('.filter-section.ouvert')).toHaveCount(0);
});

test('au téléphone : dix genres puis tous, « Effacer » vide, et ce qui filtre reste affiché', async ({ page }) => {
    await ouvrir(page, 390, 844);
    await page.locator('#btnFiltresFeuille').click();
    const feuille = page.locator('.mh-feuille');
    const vus = feuille.locator('#filterGenres .filter-tag:visible'), plus = feuille.locator('.filter-plus');
    await expect(vus).toHaveCount(10);
    await expect(feuille.locator('.filtre-ouvre:visible')).toHaveCount(0);
    await plus.click();
    await expect(plus).toHaveAttribute('aria-expanded', 'true');
    await vus.last().click();
    await plus.click();
    await expect(vus).toHaveCount(11);   // un genre choisi au fond de la liste se voit encore
    await feuille.getByRole('checkbox', { name: 'Seinen' }).check();
    await feuille.getByRole('button', { name: /^Voir/ }).click();
    const actifs = page.locator('#filterSummary');
    await expect(actifs.locator('.filter-active-chip')).toHaveText(['Tragédie', 'Seinen']);
    await expect(page.locator('#catFiltresN')).toHaveText('2');
    await page.locator('#btnFiltresFeuille').click();
    await feuille.getByRole('button', { name: 'Effacer' }).click();
    await expect(feuille.locator('.filter-tag.active')).toHaveCount(0);
    await expect(actifs).toBeHidden();
});

test('quatorze sources : des noms entiers, rien par-dessus, la rangée se parcourt à la souris', async ({ page }) => {
    const noms = ['MangaDex', 'Weeb Central', 'SushiScan', 'Chireads', 'NovelBin', 'NovelFull', 'Royal Road', 'Project Gutenberg', 'Livres en français', 'Wikisource', 'Wikisource (anglais)', 'Internet Archive', 'MANGA Plus', 'WEBTOON'];
    await page.setViewportSize({ width: 1100, height: 720 });
    await figer(page, 'light');
    await page.route(/\/api\/(v1\/)?sources(\?|$)/, (r) => r.fulfill({ json: noms.map((name, i) => ({ id: i === 1 ? 'weebcentral' : 's' + i, name, lang: 'fr', type: 'manga', unit: 'chapter', version: '1', nsfw: false, baseUrl: 'https://x.invalid', description: '' })) }));
    await page.goto('/catalogue.html', { waitUntil: 'load' });
    const barre = page.locator('#sourceBar'), cadre = page.locator('.cat-sources');
    await expect(barre.locator('button')).toHaveCount(noms.length + 1);
    expect(await barre.locator('button').evaluateAll((l) => l.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent))).toEqual([]);
    expect(await barre.evaluate((l) => [getComputedStyle(l).scrollbarWidth, l.offsetHeight - l.clientHeight])).toEqual(['none', 0]);
    await barre.evaluate((l) => { l.scrollLeft = 0; });
    await expect(cadre.locator('.defile-fleche--avant')).toBeHidden();
    await cadre.locator('.defile-fleche--apres').click();
    await expect.poll(() => barre.evaluate((l) => l.scrollLeft)).toBeGreaterThan(100);
    await expect(cadre.locator('.defile-fleche--avant')).toBeVisible();
    await barre.hover();
    await page.mouse.wheel(0, 5000);
    await expect(cadre.locator('.defile-fleche--apres')).toBeHidden();
});
