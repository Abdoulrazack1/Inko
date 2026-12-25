// ============================================================
// test/e2e/captures-reference.spec.js — régression visuelle (TST-04)
// ------------------------------------------------------------
// Six pages, trois tailles d'écran, deux thèmes ; chaque composant dans quatre
// thèmes et à trois largeurs (320, 768, 1440) ; le tout comparé à une image de référence. Tout ce qui varie est figé : données, couvertures, horloge.
//
// Les références sont rendues par la CI (Linux) : les lettres n'ont pas la
// même forme sous Windows, la comparaison n'y voudrait rien dire. Ailleurs, la
// suite est donc sautée (CAPTURES=1 pour la lancer quand même).
//
// Changement d'apparence VOULU : supprimer les images concernées, pousser,
// puis récupérer l'artefact « captures-reference » du job e2e, qui contient
// les nouvelles, et les valider. Voir docs/guides/exploitation.md.
// ============================================================
'use strict';
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.skip(process.platform !== 'linux' && process.env.CAPTURES !== '1', 'références rendues sous Linux, par la CI');
test.use({ serviceWorkers: 'block', locale: 'fr-FR', timezoneId: 'Europe/Paris', reducedMotion: 'reduce' });

const PAGES = {
    accueil: '/accueil.html', catalogue: '/catalogue.html', bibliotheque: '/bibliotheque.html',
    serie: '/serie.html?id=ref-0&source=weebcentral', lecteur: '/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1', parametres: '/parametres.html',
};
for (const [ecran, width, height] of [['bureau', 1280, 800], ['tablette', 820, 1180], ['mobile', 390, 844]]) {
    for (const theme of ['light', 'dark']) {
        for (const [nom, chemin] of Object.entries(PAGES)) {
            test(`${nom} — ${ecran}, ${theme === 'dark' ? 'sombre' : 'clair'}`, async ({ page }) => {
                await page.setViewportSize({ width: /** @type {number} */ (width), height: /** @type {number} */ (height) });
                await figer(page, theme);
                await page.goto(chemin, { waitUntil: 'load' });
                await page.evaluate(() => document.fonts.ready);
                await page.waitForTimeout(2500);
                await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
                await expect(page).toHaveScreenshot(`${nom}-${ecran}-${theme}.png`, { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.005, scale: 'css' });
            });
        }
    }
}

// UXD-29 : chaque composant à part, sur la page qui les montre tous. Un bouton
// ou une puce qui change se voit ici, avant de se voir sur six pages.
const COMPOSANTS = ['boutons', 'puces', 'onglets', 'bascules', 'champs', 'carte', 'portes', 'affiche', 'signes', 'jauges', 'vides'];
// Les couleurs ne dépendent pas de la largeur, ni la mise en page du thème :
// quatre thèmes sur grand écran, et les deux petites largeurs en clair.
const EDITIONS = [['light', 'Clair', 1440], ['dark', 'Sombre', 1440], ['contrast', 'Contraste', 1440], ['encre', 'Liseuse', 1440], ['light', 'Clair', 768], ['light', 'Clair', 320]];
for (const [theme, nom, largeur] of EDITIONS) {
    test(`composants, ${/** @type {string} */ (nom).toLowerCase()}, ${largeur} px`, async ({ page }) => {
        await page.setViewportSize({ width: /** @type {number} */ (largeur), height: 800 });
        await figer(page, 'light');
        await page.goto('/systeme.html', { waitUntil: 'load' });
        await page.locator('#syThemes').getByRole('button', { name: /** @type {string} */ (nom) }).click();
        await expect(page.locator('#syFaits li')).toHaveCount(4);
        // Les couvertures se chargent en approchant : la carte changeait de hauteur entre
        // deux planches, et les images suivantes gagnaient ou perdaient une ligne.
        await page.evaluate(() => Promise.all([...document.images].map((img) => {
            img.loading = 'eager';
            return img.complete ? null : new Promise((ok) => { img.onload = img.onerror = ok; });
        })));
        await page.waitForLoadState('networkidle');
        await page.evaluate(() => document.fonts.ready);
        await page.mouse.move(0, 0);
        // Ce qui flotte passerait devant les planches les plus hautes.
        await page.evaluate(() => document.querySelectorAll('.site-header, .sy-barre, .mobile-nav, #btnBackTop').forEach((e) => { /** @type {HTMLElement} */ (e).style.display = 'none'; }));
        // Chaque planche commence sur un pixel entier : à cheval sur deux, « vides » (811,7 px)
        // en occupait 812 ou 813 selon l'arrondi du défilement.
        await page.evaluate(() => document.querySelectorAll('.sy-planche').forEach((e) => {
            const haut = e.getBoundingClientRect().top + scrollY;
            /** @type {HTMLElement} */ (e).style.marginTop = `${parseFloat(getComputedStyle(e).marginTop) + Math.ceil(haut) - haut}px`;
        }));
        const suffixe = largeur === 1440 ? '' : '-' + largeur;
        for (const c of COMPOSANTS) {
            // « vides » mesure 811,7 px : à cheval sur deux pixels, elle en occupait 812 ou 813. La
            // planche d'au-dessus change de hauteur quand on arrive : on s'y rend, puis on cale.
            if (c === 'vides') await page.locator('#vides .sy-planche').evaluate(async (/** @type {HTMLElement} */ e) => {
                e.style.position = 'relative';
                for (let i = 0; i < 5; i++) {
                    e.scrollIntoView();
                    await new Promise((ok) => setTimeout(ok, 100));
                    const haut = e.getBoundingClientRect().top + scrollY - (parseFloat(e.style.top) || 0);
                    e.style.top = `${Math.ceil(haut) - haut}px`;
                }
            });
            await expect(page.locator(`#${c} .sy-planche`)).toHaveScreenshot(`composant-${c}-${theme}${suffixe}.png`, { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.005, scale: 'css' });
        }
    });
}
