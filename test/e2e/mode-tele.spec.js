// PLT-11 : Inko à la télécommande. Tout se fait ici avec quatre flèches, OK et
// Retour, comme sur une télévision ; aucune souris.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', viewport: { width: 1920, height: 1080 } });

const TV = 'Mozilla/5.0 (Linux; Android 12; BRAVIA 4K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 InkoTele';
const enTele = (page) => page.addInitScript(() => { localStorage.setItem('inko_tele', '1'); localStorage.setItem('inko_tele_vu', '1'); });
const vise = (page) => page.evaluate(() => {
    const a = document.activeElement;
    return a === document.body ? '' : (a.getAttribute('aria-label') || a.textContent || a.title || '').trim().replace(/\s+/g, ' ');
});
/** Appuie jusqu'à viser ce qu'on cherche. */
async function jusqua(page, touche, attendu, essais = 12) {
    for (let i = 0; i < essais; i++) {
        if (attendu.test(await vise(page))) return;
        await page.keyboard.press(touche);
        await page.waitForTimeout(120);
    }
    expect(await vise(page)).toMatch(attendu);
}

test.describe('une télévision', () => {
    test.use({ userAgent: TV });
    test('est reconnue : la page s’agrandit et l’explique une fois', async ({ page }) => {
        await figer(page, 'dark');
        await page.goto('/accueil.html');
        await expect(page.locator('html')).toHaveAttribute('data-tele', '');
        expect(await page.evaluate(() => getComputedStyle(document.documentElement).zoom)).toBe('1.5');
        await expect(page.locator('#mh-toasts')).toContainText('Mode télévision');
        await page.goto('/bibliotheque.html');
        await expect(page.locator('.manga-card').first()).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await expect(page.locator('#mh-toasts').filter({ hasText: 'Mode télévision' })).toHaveCount(0);
    });
});

test('un ordinateur reste un ordinateur', async ({ page }) => {
    await figer(page, 'dark');
    await page.goto('/accueil.html');
    await expect(page.locator('#main h1, #main h2').first()).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-tele', /.*/);
    expect(await page.evaluate(() => !!window.MHTele)).toBe(false);
});

test('la bibliothèque se parcourt aux flèches, et OK ouvre la série', async ({ page }) => {
    await figer(page, 'dark'); await enTele(page);
    await page.goto('/bibliotheque.html');
    await expect(page.locator('.tele-vise')).toBeVisible();
    await jusqua(page, 'ArrowDown', /Passeur de lune/);
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => vise(page)).toMatch(/Kaze no Uta/);
    // Descendre reste dans la grille, à la même place.
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => vise(page)).toMatch(/Sabre de papier/);
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => vise(page)).toMatch(/Kaze no Uta/);
    // À gauche de la première, le menu, sur la page où l'on est.
    await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(120);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => vise(page)).toMatch(/^Bibliothèque/);
    await page.keyboard.press('ArrowRight');
    await jusqua(page, 'ArrowDown', /Passeur de lune/);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/serie\.html/);
    // Et Retour revient d'où l'on vient.
    await expect(page.locator('.tele-vise')).toBeVisible();
    await page.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'GoBack', bubbles: true, cancelable: true })));
    await expect(page).toHaveURL(/bibliotheque\.html/);
});

test('une feuille ouverte garde les flèches pour elle, Retour la referme', async ({ page }) => {
    await figer(page, 'dark'); await enTele(page);
    await page.goto('/bibliotheque.html');
    await expect(page.locator('.tele-vise')).toBeVisible();
    await page.evaluate(() => { window.MH.confirm({ titre: 'Un choix', message: 'Oui ou non ?', ok: 'D’accord' }); });
    const fenetre = page.locator('.mh-modal');
    await expect(fenetre).toBeVisible();
    for (const t of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowUp']) {
        await page.keyboard.press(t); await page.waitForTimeout(100);
        expect(await page.evaluate(() => !!document.activeElement.closest('.mh-modal'))).toBe(true);
    }
    await page.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'GoBack', bubbles: true, cancelable: true })));
    await expect(fenetre).toHaveCount(0);
    await expect(page).toHaveURL(/bibliotheque\.html/);
});

test('dans le lecteur, les flèches tournent les pages et OK mène aux boutons', async ({ page }) => {
    await figer(page, 'dark'); await enTele(page);
    await page.goto('/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1');
    const numero = page.locator('.page-counter-badge strong').first();
    await expect(numero).toHaveText('1');
    await page.waitForFunction(() => window.MHTele);
    expect(await vise(page)).toBe('');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => !!document.activeElement.closest('.reader-toolbar'))).toBe(true);
    await jusqua(page, 'ArrowRight', /^Double$/, 20);
    await jusqua(page, 'ArrowRight', /^$|Plus d'actions/, 20);
    await expect(numero).toHaveText('1');
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => vise(page)).toBe('');
    // Rendu à la page : une flèche tourne la page, dans un sens ou dans l'autre selon l'œuvre.
    await page.keyboard.press('ArrowLeft');
    if (await numero.textContent() === '1') await page.keyboard.press('ArrowRight');
    await expect(numero).toHaveText('2');
});

test('le réglage s’active, reste à l’appareil et survit à la déconnexion', async ({ page }) => {
    await figer(page, 'dark');
    await page.goto('/parametres.html#s-apparence');
    const bascule = page.locator('#segTele');
    await expect(bascule).not.toBeChecked();
    await bascule.evaluate((b) => b.click());
    await expect(page.locator('html')).toHaveAttribute('data-tele', '');
    await expect(bascule).toBeChecked();
    expect(await page.evaluate(() => localStorage.getItem('mh_prefs') || '')).not.toContain('tele');
    await page.evaluate(() => window.API.auth.logout().catch(() => {}));
    expect(await page.evaluate(() => localStorage.getItem('inko_tele'))).toBe('1');
});

test('la manette parcourt aussi les pages', async ({ page }) => {
    await figer(page, 'dark'); await enTele(page);
    await page.addInitScript(() => {
        const boutons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
        window.__appuyer = (i, oui) => { boutons[i] = { pressed: oui, value: oui ? 1 : 0 }; };
        navigator.getGamepads = () => [{ id: 'Manette de test', index: 0, connected: true, mapping: 'standard', buttons: boutons, axes: [0, 0, 0, 0] }];
    });
    await page.goto('/bibliotheque.html');
    await expect(page.locator('.tele-vise')).toBeVisible();
    await page.waitForFunction(() => window.MHManette);
    await page.evaluate(() => window.dispatchEvent(new Event('gamepadconnected')));
    const appui = async (i) => { await page.evaluate((b) => window.__appuyer(b, true), i); await page.waitForTimeout(80); await page.evaluate((b) => window.__appuyer(b, false), i); await page.waitForTimeout(120); };
    for (let i = 0; i < 8 && !/Passeur/.test(await vise(page)); i++) await appui(13);
    await appui(15);
    await expect.poll(() => vise(page)).toMatch(/Kaze no Uta/);
    // Une série commencée reprend tout de suite, comme sur le téléphone.
    await appui(0);
    await expect(page).toHaveURL(/chapitre\.html\?manga=ref-1/);
});
