// ============================================================
// test/e2e/captures-reference.spec.js — régression visuelle (TST-04)
// ------------------------------------------------------------
// Six pages, trois tailles d'écran, deux thèmes, comparées à une image de
// référence. Tout ce qui varie est figé : données, couvertures, horloge.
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
