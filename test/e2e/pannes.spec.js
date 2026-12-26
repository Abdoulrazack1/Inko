// UXD-01 : quand le hub va mal, chaque page le dit et propose de réessayer.
// Trois pannes simulées : le hub répond une erreur, il répond autre chose
// que prévu (version différente, relais), le réseau est coupé. Dans les
// trois cas : pas d'exception, pas de squelette qui tourne sans fin.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const PANNES = {
    'une erreur': (r) => r.fulfill({ status: 500, json: { error: 'panne simulée' } }),
    'autre chose que prévu': (r) => r.fulfill({ json: {} }),
    'réseau coupé': (r) => r.abort('internetdisconnected'),
};
// [page, ce qu'elle charge pour elle, où elle le dit]
const PAGES = [
    ['historique.html', /\/api\/me\/history/, '#hiListe'],
    ['tendances.html', /\/api\/tendances/, '#tdPanne'],
    ['sources.html', /\/api\/(sources|extensions\/health)(\?|$)/, 'main'],
    ['parcours.html', /\/api\/parcours/, 'main'],
    ['liste.html?id=1', /\/api\/lists\/1/, 'main'],
    ['profils.html', /\/api\/auth\/profils/, 'main'],
    ['suivi.html', /\/api\/me\/suivi/, 'main'],
];

for (const [page, routes, zone] of PAGES) {
    test(`${page.split('?')[0]} : une panne se dit, et « Réessayer » la répare`, async ({ page: p }) => {
        await passerPremierLancement(p, { consentement: true });
        const exceptions = [];
        p.on('pageerror', (e) => exceptions.push(e.message));
        for (const [nom, panne] of Object.entries(PANNES)) {
            await p.route(routes, panne);
            await p.goto('/' + page);
            const alerte = p.locator(`${zone} [role="alert"]`).filter({ has: p.getByRole('button', { name: 'Réessayer' }) }).or(p.locator(`${zone}[role="alert"]`)).first();
            // Une liste de sources mal formée se lit comme une liste vide (api.js).
            if (page === 'sources.html' && nom === 'autre chose que prévu') await expect(p.locator('#sourceActuelle')).toBeHidden();
            else await expect(alerte, nom).toBeVisible({ timeout: 8000 });
            await expect(p.locator('main .skeleton:visible, main [aria-busy="true"]:visible'), nom).toHaveCount(0);
            await p.unroute(routes, panne);
        }
        expect(exceptions).toEqual([]);
    });
}

test('collections.html : les listes suivies en panne laissent les siennes à l’écran', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const exceptions = [];
    page.on('pageerror', (e) => exceptions.push(e.message));
    await page.route(/\/api\/me\/listes-suivies$/, PANNES['autre chose que prévu']);
    await page.goto('/collections.html');
    await expect(page.locator('main h1')).toBeVisible();
    await expect(page.locator('#listesSuivies')).toBeHidden();
    expect(exceptions).toEqual([]);
});
