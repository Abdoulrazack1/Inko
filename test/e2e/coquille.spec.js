// UXD-21 : la coquille sur grand écran — barre latérale, trois icônes en haut,
// barre de titre fondue dans l'en-tête de l'application Windows.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

async function ouvrir(page, largeur, hauteur = 900, adresse = '/bibliotheque.html') {
    await page.setViewportSize({ width: largeur, height: hauteur });
    await figer(page, 'dark');
    await page.goto(adresse, { waitUntil: 'load' });
    await page.locator('.site-header').waitFor();
    // La barre est redessinée quand la session s'ouvre : on mesure après.
    await page.evaluate(async () => { await window.API?.ready; await new Promise((k) => setTimeout(k, 60)); });
}
const nav = (page) => page.getByRole('navigation', { name: 'Navigation principale' });
const largeur = async (page) => Math.round((await nav(page).boundingBox()).width);

test('grand écran : les pages à gauche avec leur mot, trois icônes en haut', async ({ page }) => {
    await ouvrir(page, 1440);
    expect(await largeur(page)).toBe(216);
    for (const mot of ['Accueil', 'Catalogue', 'Journal', 'Mes listes', 'Téléchargements', 'Statistiques', 'Sources', 'Paramètres']) {
        await expect(nav(page).getByRole('link', { name: mot, exact: true })).toBeVisible();
    }
    await expect(nav(page).locator('[aria-current="page"]')).toContainText('Bibliothèque');
    const enHaut = page.locator('.header-actions').locator('.header-icon-btn:visible, .header-user:visible');
    expect(await enHaut.count()).toBeLessThanOrEqual(3);
    // La page commence après la barre, et rien ne déborde sur le côté.
    expect((await page.locator('main').boundingBox()).x).toBeGreaterThanOrEqual(216);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('repliée d’un clic, elle le reste à la page suivante', async ({ page }) => {
    await ouvrir(page, 1440);
    const bascule = nav(page).getByRole('button', { name: 'Replier' });
    await expect(bascule).toHaveAttribute('aria-expanded', 'true');
    await bascule.click();
    expect(await largeur(page)).toBe(64);
    await page.goto('/accueil.html', { waitUntil: 'load' });
    await page.locator('.site-header').waitFor();
    expect(await largeur(page)).toBe(64);
    // Sans le mot à l'écran, le lien garde son nom ; il s'affiche au clavier.
    const lien = nav(page).getByRole('link', { name: 'Journal', exact: true });
    await lien.focus();
    await expect(lien.locator('.rail-mot')).toHaveCSS('opacity', '1');
    await nav(page).getByRole('button', { name: 'Déplier' }).click();
    expect(await largeur(page)).toBe(216);
});

test('fenêtre moyenne : icônes seules ; sous 840 px ou téléphone couché : la barre du bas', async ({ page }) => {
    for (const l of [1100, 900, 840]) {
        await ouvrir(page, l);
        expect(await largeur(page), String(l)).toBe(64);
        await expect(page.locator('#inkoMobileNav')).toBeHidden();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(l)).toBe(true);
    }
    await page.setViewportSize({ width: 915, height: 412 });
    await expect(nav(page)).toBeHidden();
    await expect(page.locator('#inkoMobileNav')).toBeVisible();
    await page.setViewportSize({ width: 839, height: 1100 });
    await expect(nav(page)).toBeHidden();
    await expect(page.locator('#inkoMobileNav')).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.body).paddingLeft)).toBe('0px');
});

test('fenêtre basse : la barre défile, Paramètres reste atteignable', async ({ page }) => {
    await ouvrir(page, 1440, 480);
    const lien = nav(page).getByRole('link', { name: 'Paramètres' });
    await lien.scrollIntoViewIfNeeded();
    await expect(lien).toBeInViewport();
});

test('lecture privée depuis la barre', async ({ page }) => {
    await ouvrir(page, 1440);
    await nav(page).getByRole('button', { name: 'Lecture privée' }).click();
    await expect(page.locator('body')).toHaveClass(/incognito-on/);
});

test('application Windows : les boutons de fenêtre dans l’en-tête, sans bande au-dessus', async ({ page }) => {
    await page.addInitScript(() => { window.__TAURI__ = { window: { getCurrentWindow: () => ({ minimize() { window.__reduit = true; } }) } }; });
    await ouvrir(page, 1440);
    expect((await page.locator('.site-header').boundingBox()).y).toBe(0);
    await expect(page.locator('.site-header')).toHaveAttribute('data-tauri-drag-region', '');
    const profil = await page.locator('.header-actions').boundingBox();
    const boutons = await page.locator('#inko-titlebar').boundingBox();
    expect(profil.x + profil.width).toBeLessThanOrEqual(boutons.x);
    await page.getByRole('button', { name: 'Réduire', exact: true }).click();
    expect(await page.evaluate(() => window.__reduit)).toBe(true);
});

test.describe('tablette', () => {
    test.use({ hasTouch: true, isMobile: true });
    for (const [l, h] of [[1180, 820], [900, 1200]]) {
        test(`au doigt, le mot se lit sous l’icône et tout reste atteignable (${l} × ${h})`, async ({ page }) => {
            await ouvrir(page, l, h);
            expect(await largeur(page)).toBe(96);
            const liens = nav(page).locator('a:visible');
            for (const lien of await liens.all()) {
                const [icone, mot, boite] = await Promise.all([lien.locator('.mh-icon').boundingBox(), lien.locator('.rail-mot').boundingBox(), lien.boundingBox()]);
                expect(mot.y).toBeGreaterThanOrEqual(icone.y + icone.height);
                expect(mot.width).toBeLessThanOrEqual(boite.width);
                expect(boite.height).toBeGreaterThanOrEqual(44);
            }
            const p = nav(page).getByRole('link', { name: 'Paramètres' });
            await p.scrollIntoViewIfNeeded();
            await expect(p).toBeInViewport();
        });
    }
});

// Une page sans entrée à elle allume celle dont elle dépend.
test('l’aide et le quoi de neuf allument « Paramètres », les fichiers « Bibliothèque »', async ({ page }) => {
    for (const [adresse, mot] of [['/aide.html', 'Paramètres'], ['/versions.html', 'Paramètres'], ['/import.html', 'Bibliothèque']]) {
        await ouvrir(page, 1440, 900, adresse);
        const allumees = nav(page).locator('a[aria-current]');
        await expect(allumees, adresse).toHaveCount(1);
        await expect(allumees).toHaveText(mot);
        await expect(allumees).toHaveAttribute('aria-current', 'true');
    }
});

// Sous 16 px, l'iPhone zoome toute la page quand on ouvre la liste.
test('au téléphone, les listes et les champs font au moins 16 px', async ({ browser }) => {
    const telephone = await browser.newContext({ serviceWorkers: 'block', locale: 'fr-FR', isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
    const page = await telephone.newPage();
    for (const adresse of ['/catalogue.html', '/sources.html', '/serie.html?id=ref-0&source=weebcentral']) {
        await ouvrir(page, 390, 844, adresse);
        await expect(page.locator('main select:visible').first()).toBeVisible();
        const petites = await page.locator('select:visible, input:not([type=checkbox], [type=radio], [type=range], [type=date], [type=color]):visible').evaluateAll((l) => l.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.id || e.className));
        expect(petites, adresse).toEqual([]);
    }
    await telephone.close();
});

test('M14 : la barre de titre suit la fenêtre, agrandie ou en retrait', async ({ page }) => {
    await page.addInitScript(() => {
        window.__grand = false;
        window.__TAURI__ = { window: { getCurrentWindow: () => ({ isMaximized: async () => window.__grand, async toggleMaximize() { window.__grand = !window.__grand; window.dispatchEvent(new Event('resize')); } }) } };
    });
    await ouvrir(page, 1440);
    const coin = await page.locator('#inko-titlebar .tb-controls').boundingBox();
    expect(coin.y).toBe(0); expect(coin.x + coin.width).toBe(1440); expect(coin.height).toBeLessThanOrEqual(48);
    await page.getByRole('button', { name: 'Agrandir', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Restaurer', exact: true })).toBeVisible();
    // Remise à sa taille par Windows, sans passer par le bouton.
    await page.evaluate(() => { window.__grand = false; window.dispatchEvent(new Event('resize')); });
    await expect(page.getByRole('button', { name: 'Agrandir', exact: true })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await expect(page.locator('html')).toHaveClass(/fenetre-en-retrait/);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + 'titre.png', clip: { x: 740, y: 0, width: 700, height: 120 } });
});

// La fenêtre Windows n'a pas de cadre : une page sans la barre ne se ferme ni ne se déplace.
for (const p of ['404.html', 'offline.html']) test(`app Windows : ${p} garde réduire, agrandir et fermer`, async ({ page }) => {
    await page.addInitScript(() => { window.__TAURI__ = { window: { getCurrentWindow: () => ({ isMaximized: async () => false, async close() { window.__ferme = true; } }) } }; });
    await page.goto('/' + p);
    for (const nom of ['Réduire', 'Agrandir', 'Fermer']) await expect(page.getByRole('button', { name: nom, exact: true })).toBeVisible();
    const [barre, fermer] = [await page.locator('#inko-titlebar').boundingBox(), await page.getByRole('button', { name: 'Fermer', exact: true }).boundingBox()];
    expect(fermer.height).toBeLessThanOrEqual(barre.height);
    await page.getByRole('button', { name: 'Fermer', exact: true }).click();
    expect(await page.evaluate(() => window.__ferme)).toBe(true);
});

test('app Windows : une page du web s’ouvre dans le navigateur, une page d’Inko ici', async ({ page }) => {
    await page.addInitScript(() => { window.__ouverts = []; window.__TAURI__ = { core: { invoke: async (nom, o) => { if (nom === 'plugin:shell|open') window.__ouverts.push(o.path); } }, window: { getCurrentWindow: () => ({}) } }; });
    await ouvrir(page, 1440);
    await expect(page.locator('#inko-titlebar')).toBeVisible();
    await page.evaluate(() => { window.open('https://fr.wiktionary.org/wiki/chat', '_blank', 'noopener,noreferrer'); });
    expect(await page.evaluate(() => window.__ouverts)).toEqual(['https://fr.wiktionary.org/wiki/chat']);
    await page.evaluate(() => { window.open('aide.html', '_blank'); });
    await page.waitForURL(/\/aide\.html$/);
});
