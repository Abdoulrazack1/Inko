// @ts-check
// ============================================================
// fluidite.spec.js — LCP, INP et CLS bloquants (UXD-29)
// ------------------------------------------------------------
// Les trois mesures qu'un navigateur donne de ce qu'on ressent :
//   · LCP : quand le plus gros élément de l'écran est peint ;
//   · INP : le temps entre un geste et l'image qui y répond ;
//   · CLS : ce que ce geste a fait bouger sans qu'on l'ait demandé.
// Les gestes sont ceux de tous les jours, page par page, sur un processeur
// ralenti quatre fois (le téléphone moyen, pas la machine de développement).
// Les données et les couvertures sont figées : on mesure Inko, pas un site.
//
// Budgets : les seuils « bons » des Web Vitals. Inko est très en dessous
// (LCP autour de 500 ms, INP autour de 60) : un dépassement dit donc qu'on a
// ajouté un travail lourd, pas que la machine de test était fatiguée.
// ============================================================
'use strict';
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

const LCP = 2500, INP = 200, CLS = 0.1;
test.use({ serviceWorkers: 'block', locale: 'fr-FR', timezoneId: 'Europe/Paris' });

/** Un geste : [ce qu'on fait, comment]. */
const clic = (nom, sel) => [nom, async (/** @type {import('@playwright/test').Page} */ p) => { await p.locator(sel).first().click(); }];
const ecrire = (nom, sel, texte) => [nom, async (p) => { await p.locator(sel).first().click(); await p.keyboard.type(texte, { delay: 40 }); }];
const touche = (nom, t) => [nom, async (p) => { await p.keyboard.press(t); }];

const role = (nom, r, n) => [nom, async (p) => { await p.getByRole(r, { name: n }).first().click(); }];
const PAGES = {
    accueil: ['/accueil.html', [clic('changer d’onglet', '#ongletLatest'), role('personnaliser', 'button', /Personnaliser l’accueil/)]],
    catalogue: ['/catalogue.html', [clic('choisir une source', '#sourceBar button:nth-of-type(2)'), ecrire('chercher', '#catSearch', 'kaze')]],
    bibliotheque: ['/bibliotheque.html', [ecrire('filtrer', '#libSearch', 'kaze'), clic('ouvrir les filtres', '#btnLibFilters')]],
    fiche: ['/serie.html?id=ref-0&source=weebcentral', [role('les chapitres', 'button', /^Chapitres/), role('retour à l’aperçu', 'button', /^Aperçu/)]],
    lecteur: ['/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1', [touche('page suivante', 'ArrowRight'), touche('page précédente', 'ArrowLeft')]],
    parametres: ['/parametres.html', [ecrire('chercher un réglage', '#setSearch', 'theme')]],
    recherche: ['/recherche.html?q=le', [ecrire('chercher', '#seInput', ' passeur'), touche('lancer', 'Enter')]],
    statistiques: ['/stats.html', [clic('choisir les blocs', '#stBlocs')]],
};

for (const [ecran, width, height, tactile] of [['bureau', 1440, 900, false], ['téléphone', 390, 844, true]]) {
    test.describe(`fluidité — ${ecran}`, () => {
        test.use({ viewport: { width: /** @type {number} */ (width), height: /** @type {number} */ (height) }, hasTouch: /** @type {boolean} */ (tactile), isMobile: /** @type {boolean} */ (tactile) });
        for (const [nom, [chemin, gestes]] of Object.entries(PAGES)) {
            test(`${nom} s’affiche et répond vite`, async ({ page }) => {
                test.setTimeout(60_000);
                await page.addInitScript(() => {
                    const w = /** @type {any} */ (window);
                    w.__lcp = 0; w.__inp = []; w.__cls = 0; w.__qui = '';
                    const suivre = (type, options, f) => new PerformanceObserver((l) => { for (const e of l.getEntries()) f(e); }).observe({ type, buffered: true, ...options });
                    suivre('largest-contentful-paint', {}, (e) => { w.__lcp = e.startTime; w.__qui = e.element ? e.element.tagName.toLowerCase() + '.' + e.element.className : ''; });
                    suivre('event', { durationThreshold: 16 }, (e) => { if (e.interactionId) w.__inp.push({ geste: e.name, ms: e.duration, travail: Math.round(e.processingEnd - e.processingStart) }); });
                    // Un geste a le droit de changer la page pendant une demi-seconde : le navigateur l'écarte lui-même.
                    suivre('layout-shift', {}, (e) => { if (!e.hadRecentInput) w.__cls += e.value; });
                });
                await figer(page, 'light');
                const cdp = await page.context().newCDPSession(page);
                await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
                await page.goto(/** @type {string} */ (chemin), { waitUntil: 'load' });
                await page.waitForTimeout(1500);
                // Le premier geste arrête la mesure du LCP : on la lit avant.
                const { lcp, qui } = await page.evaluate(() => ({ lcp: /** @type {any} */ (window).__lcp, qui: /** @type {any} */ (window).__qui }));
                expect(lcp, `LCP de ${Math.round(lcp)} ms (${qui})`).toBeGreaterThan(0);
                expect(lcp, `LCP de ${Math.round(lcp)} ms (${qui})`).toBeLessThan(LCP);
                const releve = [];
                for (const [quoi, faire] of /** @type {any[]} */ (gestes)) {
                    await page.evaluate(() => { /** @type {any} */ (window).__inp = []; });
                    await faire(page);
                    await page.waitForTimeout(600);
                    const pire = await page.evaluate(() => /** @type {any} */ (window).__inp.sort((a, b) => b.ms - a.ms)[0] || { ms: 0 });
                    releve.push(`${quoi} ${pire.ms} ms`);
                    expect(pire.ms, `« ${quoi} » répond en ${pire.ms} ms (${pire.geste}, dont ${pire.travail} de travail)`).toBeLessThan(INP);
                }
                const cls = await page.evaluate(() => /** @type {any} */ (window).__cls);
                expect(cls, `CLS de ${cls.toFixed(3)}`).toBeLessThan(CLS);
                const dit = `LCP ${Math.round(lcp)} ms · CLS ${cls.toFixed(3)} · ${releve.join(' · ')}`;
                console.log(`fluidité ${ecran} ${nom} : ${dit}`);
                // ING-09 : dans le résumé de l'exécution GitHub, pour comparer deux demandes de fusion sans ouvrir le journal.
                if (process.env.GITHUB_STEP_SUMMARY) require('fs').appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- **${nom}**, ${ecran} : ${dit}\n`);
            });
        }
    });
}
