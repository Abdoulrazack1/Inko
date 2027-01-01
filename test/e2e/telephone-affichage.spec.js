// MOB-16 : ce qui se coupait, débordait ou se recouvrait au téléphone.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

const colonnes = (page, sel) => page.locator(sel).first().evaluate((g) => getComputedStyle(g).gridTemplateColumns.split(' ').length);
const boite = (l) => l.evaluate((e) => { const b = e.getBoundingClientRect(); return { haut: b.top, bas: b.bottom, gauche: b.left, droite: b.right }; });

test('la recherche montre trois couvertures par rangée', async ({ page }) => {
    await figer(page, 'dark');
    await page.goto('/recherche.html?q=la');
    await expect(page.locator('.se-grid .se-card').nth(2)).toBeVisible();
    // La grille est redessinée quand les sources répondent : on relit.
    await expect.poll(() => colonnes(page, '.se-grid')).toBe(3);
});

test('au catalogue et en bibliothèque, le titre garde toute la largeur de la carte', async ({ page }) => {
    await figer(page, 'dark');
    await page.goto('/catalogue.html');
    const carte = page.locator('.results-grid .manga-card').first();
    await expect(carte.locator('.card-fav-btn')).toBeVisible();
    const [titre, coeur, entiere] = await Promise.all([boite(carte.locator('.manga-card-title')), boite(carte.locator('.card-fav-btn')), boite(carte)]);
    expect(titre.droite).toBeGreaterThan(entiere.droite - 3);
    expect(coeur.haut).toBeGreaterThan(titre.bas - 5);

    await page.goto('/bibliotheque.html');
    const rangee = page.locator('.lib2-grid .lib2-card').first();
    await expect(rangee.locator('.lib2-plus')).toBeVisible();
    const [nom, points, tout] = await Promise.all([boite(rangee.locator('.lib2-title')), boite(rangee.locator('.lib2-plus')), boite(rangee)]);
    expect(nom.droite).toBeGreaterThan(tout.droite - 3);
    expect((points.haut + points.bas) / 2).toBeGreaterThan(nom.bas);
    await rangee.locator('.lib2-plus').click();
    await expect(page.getByRole('menu')).toBeVisible();
});

test('en grand texte, les six mots de la barre du bas restent entiers', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 740 });
    await figer(page, 'dark');
    // Android grossit le texte après les feuilles de style : on multiplie de la même façon.
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
        const s = document.createElement('style');
        s.textContent = '.mnav-item.mnav-item{font-size:calc(max(11px, min(.6875rem, 3.1vw)) * 1.3 * var(--onglets-part, 1))}';
        document.head.append(s);
    }));
    await page.goto('/parametres.html');
    await expect(page.locator('.mnav-label')).toHaveCount(6);
    await expect.poll(() => page.locator('.mnav-label').evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent))).toEqual([]);
    expect(await page.locator('.mnav-label').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(11);
});

// MOB-34 : 320 px et un texte à 150 %. Le titre se coupait, et prenait la place du bouton « Retour ».
test('en grand texte, le titre de l’écran reste entier et « Retour » garde sa taille', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await figer(page, 'dark');
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
        const s = document.createElement('style');
        s.textContent = '.appbar .appbar-titre{font-size:calc(var(--t-l) * 1.5 * var(--titre-part, 1))}.results-count,.sort-select{font-size:calc(var(--t-s) * 1.5)}';
        document.head.append(s);
    }));
    for (const p of ['parametres', 'historique', 'downloads', 'catalogue']) {
        await page.goto(`/${p}.html`);
        const titre = page.locator('.appbar-titre');
        await expect(titre).toBeVisible();
        await expect.poll(() => titre.evaluate((t) => t.scrollWidth <= t.clientWidth && t.scrollHeight <= t.clientHeight + 2 && t.getBoundingClientRect().top >= 0), p).toBe(true);
        if (p !== 'catalogue') expect((await page.locator('.appbar-retour').boundingBox()).width).toBe(40);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), p).toBeLessThanOrEqual(320);
    }
    // Un bouton arrivé après coup (« ⋯ ») prend de la place : le titre se remesure.
    await page.goto('/parametres.html');
    await page.locator('.appbar').evaluate((b) => { const x = document.createElement('i'); x.style.cssText = 'flex:none;width:40px'; b.append(x); });
    await expect.poll(() => page.locator('.appbar-titre').evaluate((t) => t.scrollWidth <= t.clientWidth && t.scrollHeight <= t.clientHeight + 2)).toBe(true);
    await page.goto('/catalogue.html');
    // Le nombre de séries passe au-dessus des boutons au lieu de finir en « 8 sé… ».
    await expect(page.locator('#resultsCount')).toContainText('série');
    expect(await page.locator('#resultsCount').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
});

test('la fiche d’une série tient dans l’écran pendant qu’elle charge', async ({ page }) => {
    await figer(page, 'dark');
    await page.route(/\/api\/.*mangas\/ref-1/, () => { /* sans réponse : l'attente reste à l'écran */ });
    await page.goto('/serie.html?id=ref-1&source=weebcentral');
    await expect(page.locator('.mh-sq-fiche')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('sans réseau, la recherche le dit au lieu d’accuser le titre', async ({ page, context }) => {
    await figer(page, 'dark');
    await page.goto('/recherche.html');
    await page.route(/\/api\/search-all/, (r) => r.fulfill({ json: { query: '', groups: [] } }));
    await context.setOffline(true);
    await page.locator('#seInput').fill('orchidée');
    await page.locator('#seInput').press('Enter');
    await expect(page.locator('#main')).toContainText('Pas de réseau');
    await expect(page.locator('#main')).not.toContainText('Aucun résultat');
    await expect(page.locator('#main a[href="downloads.html"]')).toBeVisible();
    await context.setOffline(false);
});

// C61 : le clavier s'ouvrait avec la page, la figeait et couvrait les genres ou les résultats.
test('au doigt, la recherche n’ouvre pas le clavier toute seule', async ({ page }) => {
    await figer(page, 'dark');
    for (const adresse of ['/recherche.html', '/recherche.html?q=la']) {
        await page.goto(adresse);
        await expect(page.locator('.se-group, .se-card').first()).toBeVisible();
        await expect(page.locator('#seInput')).not.toBeFocused();
    }
    await page.locator('#seInput').tap();
    await expect(page.locator('#seInput')).toBeFocused();
});

test('un message court ne se pose pas sur le bandeau du bas', async ({ page }) => {
    await figer(page, 'dark');
    await page.goto('/import.html');
    await page.evaluate(() => { window.MH.bandeau({ texte: 'Une nouvelle version d’Inko est installée.', action: 'Recharger', onAction() {} }); window.MH.toast('Importé'); });
    const [bandeau, message] = [page.locator('.mh-bandeau.visible'), page.locator('#mh-toasts > *').first()];
    await expect(bandeau).toBeVisible(); await expect(message).toBeVisible();
    await page.waitForTimeout(500);
    expect((await boite(message)).bas).toBeLessThanOrEqual((await boite(bandeau)).haut);
});
