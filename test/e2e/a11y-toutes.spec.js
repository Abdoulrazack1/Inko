// ============================================================
// test/e2e/a11y-toutes.spec.js — les pages que a11y.spec.js ne voyait pas
// ------------------------------------------------------------
// Chaque page avec ses données, deux fois : en clair sur PC, en sombre au
// téléphone. Les données sont figées : le résultat ne dépend d'aucune source.
// ============================================================
'use strict';
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');

test.use({ serviceWorkers: 'block', locale: 'fr-FR', timezoneId: 'Europe/Paris', reducedMotion: 'reduce' });

const PAGES = ['404', 'aide', 'aide.html?q=lire', 'aide.html#sauvegarder-et-restaurer', 'anilist', 'auteur.html?nom=Autrice+1', 'bienvenue',
    'chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1', 'collections', 'collection-detail.html?id=1', 'comparer', 'confidentialite', 'connexion', 'doublons', 'downloads',
    'genre.html?nom=Aventure', 'historique', 'import', 'ecouter.html?id=1', 'liste', 'liste.html?id=9', 'localreader', 'notes', 'offline', 'parcours', 'parcours.html?p=sport', 'clubs', 'recherche.html?q=lune', 'reference-api',
    'serie.html?id=ref-0&source=weebcentral', 'stats', 'suivi-retour', 'systeme', 'versions'];

for (const p of PAGES) {
    test(`accessibilité — ${p}`, async ({ page }) => {
        test.setTimeout(120_000);
        for (const [theme, width, height] of [['light', 1280, 900], ['dark', 390, 844]]) {
            await page.setViewportSize({ width: Number(width), height: Number(height) });
            await figer(page, String(theme));
            await page.goto('/' + (p.includes('.html') ? p : p + '.html'), { waitUntil: 'load' });
            await page.waitForTimeout(1200);
            const { nombre, rapport } = await bloquantes(page);
            expect.soft(nombre, `${theme}, ${width} px\n${rapport}`).toBe(0);
        }
    });
}
