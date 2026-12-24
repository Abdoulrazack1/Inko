// DS-05 : menus déroulants et menu contextuel, entièrement au clavier.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });

const actif = (page) => page.evaluate(() => (document.activeElement?.textContent || '').trim());

test('menu contextuel d’une carte : Maj+F10, flèches, lettre, Échap', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await passerPremierLancement(page, { consentement: true });
    const favs = [{ mangaId: 'k1', title: 'Clavier', source: 'mangadex', status: 'reading', cover: '' }];
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: favs }));
    await page.goto('/bibliotheque.html');
    const lien = page.locator('a.lib2-card[data-manga-id="k1"]');
    await lien.focus();
    await page.keyboard.press('Shift+F10');
    const menu = page.getByRole('menu', { name: 'Clavier' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    expect(await actif(page)).toContain('Ouvrir la série');
    await page.keyboard.press('ArrowDown');
    expect(await actif(page)).toContain('Ouvrir dans un nouvel onglet');
    await page.keyboard.press('End');
    expect(await actif(page)).toContain('Retirer de ma bibliothèque');
    await page.keyboard.press('ArrowDown');
    expect(await actif(page)).toContain('Ouvrir la série');
    await page.keyboard.press('t');
    expect(await actif(page)).toContain('Télécharger le prochain chapitre');
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(lien).toBeFocused();
    // La touche Menu ouvre le même, une seule fois.
    await page.keyboard.press('ContextMenu');
    await expect(page.locator('.mh-contexte')).toHaveCount(1);
    await page.keyboard.press('Escape');
});

test('le clavier commun : entrées masquées sautées, lettre accentuée, Tab ferme', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/bibliotheque.html');
    await page.evaluate(() => {
        const b = document.createElement('button'); b.id = 'ouvreur'; b.textContent = 'Ouvrir';
        const m = document.createElement('div');
        m.innerHTML = '<button role="menuitem">Lire</button><button role="menuitem" hidden>Caché</button>'
            + '<button role="menuitem" disabled>Désactivé</button><button role="menuitem">Épingler</button>'
            + '<button role="menuitemradio" aria-checked="false">Synchroniser</button>';
        document.body.append(b, m);
        b.focus();
        // @ts-ignore
        window.__ferme = 0;
        // @ts-ignore
        window.MH.menuClavier(m, b, () => { window.__ferme++; m.remove(); });
    });
    expect(await actif(page)).toBe('Lire');
    await page.keyboard.press('ArrowDown');
    expect(await actif(page)).toBe('Épingler');
    await page.keyboard.press('ArrowDown');
    expect(await actif(page)).toBe('Synchroniser');
    await page.keyboard.press('e');
    expect(await actif(page)).toBe('Épingler');
    await page.keyboard.press('Home');
    expect(await actif(page)).toBe('Lire');
    await page.keyboard.press('Tab');
    // @ts-ignore
    expect(await page.evaluate(() => window.__ferme)).toBe(1);
});

// UXD-01 : au téléphone, « Retour » ferme le menu ; il quittait la page.
test.describe('au téléphone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    test('« Retour » ferme le menu d’une carte sans quitter la page, et ses actions partent quand même', async ({ page }) => {
        await figer(page, 'light');
        await page.goto('/stats.html');
        await page.goto('/accueil.html');
        const plus = page.locator('main .df-plus').first();
        await plus.tap();
        const menu = page.locator('.mh-contexte');
        await expect(menu).toBeVisible();
        await page.goBack();
        await expect(menu).toHaveCount(0);
        expect(new URL(page.url()).pathname).toBe('/accueil.html');

        await plus.tap();
        await menu.getByRole('menuitem', { name: 'Voir la fiche' }).tap();
        await expect(page).toHaveURL(/\/serie\.html\?/);
        await page.goBack();
        await expect(page).toHaveURL(/\/accueil\.html/);
    });
});

test('l’onglet de la bibliothèque est dans l’adresse : recharger le retrouve', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/bibliotheque.html');
    await page.locator('.lib2-tab[data-tab="bookmarks"]').click();
    await expect(page).toHaveURL(/#bookmarks$/);
    await page.reload();
    await expect(page.locator('.lib2-tab[data-tab="bookmarks"]')).toHaveAttribute('aria-selected', 'true');
    await page.locator('.lib2-tab[data-tab="library"]').click();
    await expect(page).toHaveURL(/\/bibliotheque\.html$/);
});

test('« ⋯ » d’une série et du lecteur : dans l’écran même bas, et lisibles par un lecteur d’écran', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 620 });
    await figer(page, 'light');
    await page.goto('/serie.html?id=ref-0&source=weebcentral');
    await page.locator('#btnMore').click();
    const menu = page.locator('#moreMenu');
    await expect(menu).toBeVisible();
    expect(await menu.evaluate((m) => m.getBoundingClientRect().bottom <= window.innerHeight)).toBe(true);
    await expect(menu.getByRole('menuitemcheckbox', { name: 'Lire en privé' })).toHaveAttribute('aria-checked', 'false');
    expect((await bloquantes(page)).rapport).toBe('');
    await page.goto('/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1');
    await page.locator('#btnReaderMore').click();
    await expect(page.locator('#readerMoreMenu')).toBeVisible();
    await page.keyboard.press('End');
    await expect(page.locator('#btnZoomIn')).toBeFocused();
    expect((await bloquantes(page)).rapport).toBe('');
});
