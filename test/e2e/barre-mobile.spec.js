// DS-10 : la barre d'onglets du téléphone ne masque rien, même quand elle
// grandit (texte agrandi, libellés sur deux lignes).
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function releve(page) {
    return page.evaluate(() => {
        const nav = /** @type {HTMLElement} */ (document.getElementById('inkoMobileNav'));
        const b = nav.getBoundingClientRect();
        const reserve = parseFloat(getComputedStyle(document.body).paddingBottom);
        const jeton = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--mh-barre-onglets'));
        // Le dernier contrôle de la page, une fois tout en bas.
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
        const ctrl = [...document.querySelectorAll('main a[href], main button, footer a[href], footer button')]
            .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
        const dernier = ctrl[ctrl.length - 1]?.getBoundingClientRect();
        return { haut: b.top, h: b.height, reserve, jeton, dernierBas: dernier ? dernier.bottom : 0 };
    });
}

for (const [nom, css] of [['texte normal', ''], ['libellés agrandis', '.mnav-label{font-size:200%!important;white-space:normal}']]) {
    for (const p of ['bibliotheque', 'parametres']) {
        test(`${p}, ${nom} : la réserve suit la barre`, async ({ page }) => {
            await passerPremierLancement(page, { consentement: true });
            await page.goto(`/${p}.html`);
            if (css) await page.addStyleTag({ content: css });
            await page.waitForTimeout(400);
            const r = await releve(page);
            expect(Math.abs(r.jeton - r.h), `jeton ${r.jeton} pour une barre de ${r.h}`).toBeLessThanOrEqual(1);
            expect(r.reserve).toBeGreaterThanOrEqual(r.h + 16 - 1);
            await page.waitForTimeout(200);
            const apres = await releve(page);
            expect(apres.dernierBas, 'le dernier contrôle reste au-dessus de la barre').toBeLessThanOrEqual(apres.haut + 1);
        });
    }
}

test('le bouton « remonter » se pose au-dessus d’une barre agrandie', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#lecture');
    await page.addStyleTag({ content: '.mnav-label{font-size:200%!important;white-space:normal}' });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const haut = page.locator('#btnBackTop');
    test.skip(!(await haut.count()), 'pas de bouton sur cette page');
    await page.waitForTimeout(600);
    const [b, n] = await Promise.all([haut.boundingBox(), page.locator('#inkoMobileNav').boundingBox()]);
    test.skip(!b || !b.height, 'bouton masqué');
    expect(b.y + b.height).toBeLessThanOrEqual(n.y);
});
