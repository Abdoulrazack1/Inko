'use strict';
// FON-05 : retirer des séries, fermer la page, revenir — et les récupérer.
// Contre le vrai serveur : le test unitaire, lui, invente les réponses.
const { test, expect } = require('@playwright/test');
const { ouvrir } = require('../helpers/e2e');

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
        for (const id of ids) await window.API.me.addFavorite(id, { title: 'Série ' + id, source: 'mangadex' });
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
    await page.evaluate((ids) => window.API.me.removeFavorites(ids), IDS);
});
