// UXD-39 : tous les champs de saisie ont le même dessin, et 44 px de haut au téléphone.
// Deux formes, pas une de plus : le coin de 10 px dans un formulaire, la pilule
// pour ce qui cherche ou trie dans une barre d'outils.
const { test, expect } = require('@playwright/test');
const { toutesRubriques } = require('../helpers/e2e');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const PAGES = ['accueil', 'catalogue', 'bibliotheque', 'serie?id=ref-0&source=weebcentral', 'recherche', 'parametres', 'historique', 'notes', 'sources', 'downloads', 'import'];
const SEL = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=hidden]):not([type=color]), select, textarea';
for (const [nom, width] of [['au téléphone', 390], ['sur PC', 1280]]) test(nom, async ({ page }) => {
    test.setTimeout(90_000);
    await figer(page, 'light');
    await page.setViewportSize({ width, height: 900 });
    const ecarts = [];
    for (const adresse of PAGES) {
        const [p, q] = adresse.split('?');
        await page.goto(`/${p}.html${q ? '?' + q : ''}`, { waitUntil: 'load' });
        await toutesRubriques(page);
        await page.waitForTimeout(500);
        ecarts.push(...await page.locator(SEL).filter({ visible: true }).evaluateAll((es, o) => es.filter((e) => {
            const c = getComputedStyle(e);
            if (c.borderTopWidth === '0px') return false;   // le cadre est porté par son bloc
            const outil = e.matches('[type=search], [enterkeyhint=search]') || (e.tagName === 'SELECT' && !e.matches('.set-input, .list-modal-input'));
            return !(c.borderTopLeftRadius === '10px' || (outil && c.borderTopLeftRadius === '999px')) || c.borderTopStyle !== 'solid'
                || (o.tel && !e.classList.contains('champ--compact') && e.getBoundingClientRect().height < 44);
        }).map((e) => `${o.p} : ${e.id || e.name || e.className} ${getComputedStyle(e).borderTopLeftRadius} ${Math.round(e.getBoundingClientRect().height)} px`), { p, tel: width < 641 }));
    }
    expect(ecarts).toEqual([]);
});
