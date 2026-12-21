'use strict';
// BIB-14 : regrouper la bibliothèque par statut, source ou auteur, en
// sections repliables. Les favoris sont simulés ; le choix est remis à
// « Sans regroupement » à la fin, la base e2e étant partagée.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

test.use({ serviceWorkers: 'block' });

test('regrouper par statut, replier une section, puis par auteur', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await passerPremierLancement(page, { consentement: true });
    const favs = [
        { mangaId: 'grA', title: 'Alpha', source: 'mangadex', status: 'reading', cover: '', perso: { author: 'Oda' } },
        { mangaId: 'grB', title: 'Bêta', source: 'mangadex', status: 'completed', cover: '' },
        { mangaId: 'grC', title: 'Gamma', source: 'mangadex', status: 'reading', cover: '', perso: { author: 'Oda' } },
        { mangaId: 'grD', title: 'Delta', source: 'mangadex', status: 'planned', cover: '', perso: { author: 'Urasawa' } },
    ];
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: favs }));
    await page.route(/\/me\/read-chapters(\?|$)/, (r) => r.fulfill({ json: {} }));
    await page.goto('/bibliotheque.html');
    await expect(page.locator('[data-manga-id="grA"]')).toBeVisible();
    const choisir = (v) => page.locator('#libGroup').selectOption(v);
    try {
        await choisir('statut');
        const tetes = page.locator('#libGrid .lib-groupe-nom');
        await expect(tetes).toHaveText(['En cours', 'À lire', 'Terminé']);
        await expect(page.locator('#libGrid .lib-groupe-n').first()).toHaveText('2 séries');

        // Replier « En cours » : ses deux séries disparaissent, le choix est retenu.
        const enCours = page.locator('.lib-groupe-tete[data-groupe="reading"]');
        await enCours.click();
        await expect(enCours).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('[data-manga-id="grA"]')).toHaveCount(0);
        await expect(page.locator('[data-manga-id="grD"]')).toBeVisible();
        await expect(page.locator('.lib-groupe-tete[data-groupe="reading"]')).toBeFocused();
        await page.reload();
        await expect(page.locator('#libGroup')).toHaveValue('statut');
        await expect(page.locator('.lib-groupe-tete[data-groupe="reading"]')).toHaveAttribute('aria-expanded', 'false');
        await page.locator('.lib-groupe-tete[data-groupe="reading"]').click();
        await expect(page.locator('[data-manga-id="grA"]')).toBeVisible();

        // Par auteur : celui de la fiche ; sans auteur, en dernier.
        await choisir('auteur');
        await expect(tetes).toHaveText(['Oda', 'Urasawa', 'Auteur non renseigné']);
    } finally {
        await choisir('');
        await expect(page.locator('#libGrid .lib-groupe')).toHaveCount(0);
        await page.evaluate(() => window.Storage?.setPref?.('bib_groupes_replies', '{}'));
    }
});
