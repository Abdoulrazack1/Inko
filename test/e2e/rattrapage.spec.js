'use strict';
// FON-05 : retirer des séries, fermer la page, revenir — et les récupérer.
// Contre le vrai serveur : le test unitaire, lui, invente les réponses.
const { test, expect } = require('@playwright/test');
const { ouvrir } = require('../helpers/e2e');

// Le service worker répondrait avant les réponses simulées.
test.use({ serviceWorkers: 'block' });

const IDS = ['rattrapage-1', 'rattrapage-2'];

test('des séries retirées reviennent depuis le menu de la bibliothèque', async ({ page }) => {
    const exceptions = [];
    page.on('pageerror', (e) => exceptions.push(String(e)));
    await ouvrir(page, '/bibliotheque.html');
    const presents = () => page.evaluate(async (ids) => {
        const favs = await window.API.me.favorites();
        return favs.filter((f) => ids.includes(f.mangaId || f.manga_id)).length;
    }, IDS);

    await page.evaluate(async (ids) => {
        for (const id of [...ids, 'rattrapage-reste']) await window.API.me.addFavorite(id, { title: 'Série ' + id, source: 'mangadex' });
        await window.API.me.removeFavorites(ids);
    }, IDS);
    expect(await presents()).toBe(0);

    await ouvrir(page, '/bibliotheque.html');
    await page.click('#btnLibMore');
    await page.click('#btnLibRattrapage');
    const boite = page.getByRole('dialog', { name: 'Retraits et changements récents' });
    await expect(boite).toContainText('2 séries retirées');
    await boite.locator('[data-lot]').first().click();
    await expect(boite.locator('[data-lot]').first()).toHaveText('Annulé ✓');
    expect(await presents()).toBe(2);

    // Fermer recharge la bibliothèque : les séries y sont de nouveau.
    await Promise.all([page.waitForEvent('load'), boite.locator('[data-fermer]').click()]);
    await expect(page.locator('#libGrid')).toContainText('Série rattrapage-1');
    expect(exceptions).toEqual([]);
    await page.evaluate((ids) => window.API.me.removeFavorites(ids), [...IDS, 'rattrapage-reste']);
});

// UXD-92 : la barre d'outils attend la première série, et son menu avec elle.
test('bibliothèque vide : les séries retirées se retrouvent quand même', async ({ page }) => {
    await page.route(/\/api\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [] }));
    await ouvrir(page, '/bibliotheque.html');
    await expect(page.locator('#btnLibMore')).toBeHidden();
    await page.getByRole('button', { name: 'Séries retirées récemment' }).click();
    await expect(page.getByRole('dialog', { name: 'Retraits et changements récents' })).toBeVisible();
});

for (const [ou, taille] of /** @type {const} */ ([['PC', { width: 1280, height: 700 }], ['téléphone', { width: 390, height: 700 }]])) {
    test(`une longue liste défile dans la fenêtre, le bouton Fermer reste visible — ${ou}`, async ({ page }) => {
        await page.setViewportSize(taille);
        await page.route('**/corbeille**', (r) => r.fulfill({ json: { dureeJours: 30, lots: Array.from({ length: 30 }, (_, i) => (
            { lot: 'l' + i, nombre: 1, apercu: ['Série ' + i], supprimeLe: '2026-12-20T10:00:00Z' })) } }));
        await page.route(/\/api\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [{ mangaId: 'reste', title: 'Une série', source: 'mangadex' }] }));
        await ouvrir(page, '/bibliotheque.html');
        await page.click('#btnLibMore');
        await page.click('#btnLibRattrapage');
        const boite = page.getByRole('dialog', { name: 'Retraits et changements récents' });
        await expect(boite.locator('[data-lot]')).toHaveCount(30);
        const b = /** @type {any} */ (await boite.boundingBox());
        expect(b.y).toBeGreaterThanOrEqual(0);
        expect(b.y + b.height).toBeLessThanOrEqual(taille.height);
        await expect(boite.getByText('Retraits et changements récents')).toBeInViewport();
        await expect(boite.locator('[data-fermer]')).toBeInViewport({ ratio: 1 });
        await boite.locator('[data-lot]').last().scrollIntoViewIfNeeded();
        await expect(boite.locator('[data-fermer]')).toBeInViewport({ ratio: 1 });
    });
}
