// DS-05 : menus déroulants et menu contextuel, entièrement au clavier.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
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
    expect(await actif(page)).toContain('Marquer la série comme lue');
    await page.keyboard.press('ArrowDown');
    expect(await actif(page)).toContain('Ouvrir la série');
    await page.keyboard.press('t');
    expect(await actif(page)).toContain('Télécharger le prochain chapitre');
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(lien).toBeFocused();
    // La touche Menu ouvre le même, une seule fois.
    await page.keyboard.press('ContextMenu');
    await expect(page.locator('.mh-menu-carte')).toHaveCount(1);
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
