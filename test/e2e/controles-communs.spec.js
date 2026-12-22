// DS-09 : au doigt, une même sorte de contrôle a la même taille partout.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const SORTES = {
    onglet: { sel: '[role="tab"], .lib2-tab, .decouvrir-onglet', hauteur: 44 },
    // Les puces de la rangée de sources ont 44 px pour de vrai (A11-05, catalogue.css).
    puce: { sel: '.quick-filter-btn:not(.cat-sourcebar > *), .nt-pill, .lib2-chip, .se-chip, .chap-filter, .hqf-btn', hauteur: 36 },
    segment: { sel: '.view-btn, .rs-seg button, .ns-seg button', hauteur: 44 },   // A11-05 : 40 → 44
};

async function hauteurs(page, sel) {
    return page.locator(sel).evaluateAll((l) => l.filter((e) => e.getClientRects().length)
        .map((e) => `${e.className.split(' ')[0]} ${Math.round(e.getBoundingClientRect().height)}`));
}

for (const p of ['bibliotheque', 'accueil', 'catalogue', 'notifications']) {
    test(`${p} : onglets, puces et segments aux tailles communes`, async ({ page }) => {
        await passerPremierLancement(page, { consentement: true });
        await page.goto(`/${p}.html`);
        await page.waitForTimeout(1500);
        let vus = 0;
        for (const [sorte, { sel, hauteur }] of Object.entries(SORTES)) {
            for (const x of await hauteurs(page, sel)) {
                vus++;
                const h = Number(x.split(' ').pop());
                expect(h, `${sorte} ${x}`).toBeGreaterThanOrEqual(hauteur);
                expect(h, `${sorte} ${x} : plus haut que les autres de sa sorte`).toBeLessThanOrEqual(hauteur + 4);
            }
        }
        expect(vus, 'la page doit montrer au moins un contrôle mesuré').toBeGreaterThan(0);
    });
}

test('l’interrupteur se vise au doigt, s’atteint au clavier et dit son état', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    // Une source qui ne répond pas : les blocs attendent, pas les interrupteurs.
    await page.route(/\/sources\/[^/]+\/mangas\//, () => {});
    await page.route(/\/me\/progress(\?|$)/, (r) => r.request().method() === 'GET' ? r.fulfill({ json: { 'lente-1': { chapterId: 'c1', chapter: 1, page: 1, source: 'weebcentral' } } }) : r.fallback());
    await page.goto('/profil.html#tab-confidentialite');
    // Les réglages arrivent du serveur après le premier affichage.
    await page.waitForTimeout(2500);
    const inter = page.getByRole('switch', { name: 'Statistiques et badges' });
    await expect(inter).toBeAttached();
    await inter.scrollIntoViewIfNeeded();
    const b = await inter.boundingBox();
    expect(b && [Math.round(b.width), Math.round(b.height)]).toEqual([44, 26]);
    const avant = await inter.getAttribute('aria-checked');
    await inter.focus();
    await page.keyboard.press('Space');
    await expect(inter).toHaveAttribute('aria-checked', avant === 'true' ? 'false' : 'true');
    // Remis comme avant : la base d'essai garde son réglage.
    await page.keyboard.press('Enter');
    await expect(inter).toHaveAttribute('aria-checked', String(avant));
});
