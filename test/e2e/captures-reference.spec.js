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
        // Le cadre de la fenêtre flotte aussi : il barrait la dernière planche, plus ou moins haut.
        await page.addStyleTag({ content: '.capture-cachee, .page-body::after{display:none!important}' });
        const suffixe = largeur === 1440 ? '' : '-' + largeur;
        for (const c of COMPOSANTS) {
            const planche = page.locator(`#${c} .sy-planche`);
            // Seule à l'écran : une couverture réessayée plus haut, deux secondes plus
            // tard, la déplaçait d'une fraction de pixel pendant qu'on la comparait.
            await planche.evaluate((e) => {
                document.querySelectorAll('.capture-cachee').forEach((x) => x.classList.remove('capture-cachee'));
                for (let n = e; n.parentElement && n !== document.body; n = n.parentElement) {
                    // Une grille garde ses colonnes : le sommaire tient la largeur de la page.
                    if (/grid/.test(getComputedStyle(n.parentElement).display)) continue;
                    for (const x of n.parentElement.children) if (x !== n) x.classList.add('capture-cachee');
                }
            });
            // Posée sur un pixel entier : une fraction de pixel au-dessus d'elle
            // suffisait à lui donner une ligne de plus ou de moins.
            const poser = async () => {
                await planche.evaluate((e) => { e.style.position = 'relative'; e.style.top = '0px'; });
                await planche.scrollIntoViewIfNeeded();
                // Relu après chaque pas, au lieu d'être cru : le navigateur place au
                // 64e de pixel et tronque, et la page bouge encore quand on y descend.
                for (let i = 0; i < 12; i++) {
                    const ecart = await planche.evaluate((e) => {
                        const y = e.getBoundingClientRect().top + scrollY, manque = Math.round(y) - y;
                        if (Math.abs(manque) < 0.001) return 0;
                        e.style.top = `${parseFloat(e.style.top) + manque + 0.004}px`;
                        return manque;
                    });
                    if (!ecart) return;
                }
            };
            const comparer = (timeout) => expect(planche).toHaveScreenshot(`composant-${c}-${theme}${suffixe}.png`, { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.005, scale: 'css', timeout });
            // Sur une machine chargée, le haut de la page bouge parfois encore après
            // la pose : on repose la planche avant de juger une dernière fois.
            for (const attente of [3000, 5000, 10000]) {
                await poser();
                try { await comparer(attente); break; } catch (e) { if (attente === 10000) { e.message += `\nposition : ${JSON.stringify(await planche.boundingBox())}`; throw e; } }
            }
        }
    });
}
