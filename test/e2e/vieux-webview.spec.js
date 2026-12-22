// MOB-05 : l'interface telle que l'ouvre le WebView d'Android 8. On retire du
// navigateur ce que ce moteur n'a pas, on charge compat.js comme le fait l'APK,
// et chaque page doit montrer son contenu sans une erreur.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', viewport: { width: 411, height: 731 } });

const COMPAT = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'assets', 'js', 'compat.js'), 'utf8');
const VIEILLIR = `(() => {
    const oter = (o, ...noms) => noms.forEach((n) => { delete o[n]; });
    oter(Element.prototype, 'replaceChildren', 'toggleAttribute');
    oter(DocumentFragment.prototype, 'replaceChildren');
    oter(Object, 'fromEntries', 'hasOwn', 'groupBy');
    oter(Array.prototype, 'flat', 'flatMap', 'at', 'findLast', 'findLastIndex', 'toSorted', 'toReversed');
    oter(String.prototype, 'at', 'matchAll', 'replaceAll', 'trimStart', 'trimEnd');
    oter(Promise, 'allSettled', 'any'); oter(Promise.prototype, 'finally');
    oter(window, 'ResizeObserver', 'queueMicrotask', 'structuredClone', 'CSSStyleSheet');
})();`;

for (const [page_, attendu] of [
    ['accueil.html', 'main'], ['bibliotheque.html', '.lib2-card[data-manga-id]'], ['catalogue.html', '#resultsGrid > *'],
    ['serie.html?id=ref-0&source=weebcentral', '#btnFavorite'], ['chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1', '.reader-page-img'],
    ['parametres.html', '.set-som-groupe'], ['parametres.html#lecture', '#segEchelle'], ['notifications.html', '#ntList .mh-etat-vide'], ['sources.html', '#sourcesGrid > *'],
]) test('sur un vieux WebView : ' + page_.split('?')[0].replace('#', ' '), async ({ page }) => {
    const erreurs = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    await figer(page, 'dark');
    await page.addInitScript({ content: VIEILLIR + COMPAT });
    await page.goto('/' + page_);
    await expect(page.locator(attendu).first()).toBeVisible();
    await page.waitForTimeout(600);
    expect(erreurs).toEqual([]);
});
