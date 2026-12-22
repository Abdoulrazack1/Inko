// SRC-07 : ouvrir le site d'une source pour passer soi-même la vérification qu'il demande.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

async function simulerSante(page, sante) {
    await page.route(/\/api\/extensions\/health(\?|$)/, async (r) => {
        const reel = await (await r.fetch()).json();
        // Les autres sources repartent d'un état neutre : leur vraie santé dépend du réseau.
        for (const s of reel) Object.assign(s, s.id === 'mangadex' ? { historique: null, ...sante } : { oks: 0, fails: 0, streak: 0, error: null, historique: null });
        return r.fulfill({ json: reel });
    });
}

test('un site qui demande une vérification le dit, et s’ouvre à part', async ({ page, context }) => {
    await passerPremierLancement(page, { consentement: true });
    await simulerSante(page, { oks: 0, fails: 4, streak: 4, error: 'HTTP 403 : Just a moment… (Cloudflare)' });
    await page.goto('/sources.html');
    const carte = page.locator('.source-card[data-id="mangadex"]');
    const note = carte.locator('.src-verif');
    await expect(note).toContainText('Le site demande une vérification. Ouvrez-le et passez-la vous-même');
    await expect(page.locator('.src-verif')).toHaveCount(1);          // les autres sources n'en demandent pas

    // Le site ne doit pas être réellement appelé pendant le test.
    await context.route(/mangadex\.org/, r => r.fulfill({ body: '<title>site</title>', contentType: 'text/html' }));
    const [onglet] = await Promise.all([
        context.waitForEvent('page'),
        note.getByRole('button', { name: 'Ouvrir le site' }).click(),
    ]);
    expect(new URL(onglet.url()).hostname).toMatch(/mangadex\.org$/);
    await expect(page.locator('.toast, .mh-toast').last()).toContainText('appuyez sur « Tester »');
    await onglet.close();
});

test('dans l’app de bureau, le site s’ouvre dans une fenêtre Inko, sans onglet', async ({ page, context }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript(() => {
        window.__appels = [];
        window.__TAURI__ = { core: { invoke: async (cmd, args) => { window.__appels.push([cmd, args]); if (cmd !== 'ouvrir_site') throw new Error('inconnue'); } } };
    });
    await page.goto('/sources.html');
    let onglets = 0;
    context.on('page', () => { onglets++; });
    await page.locator('.source-card[data-id="mangadex"] .source-plus summary').click();
    await page.locator('.source-card[data-id="mangadex"] .source-plus [data-site]').click();
    await expect.poll(() => page.evaluate(() => window.__appels.filter(a => a[0] === 'ouvrir_site'))).toEqual([
        ['ouvrir_site', { adresse: expect.stringMatching(/^https:\/\/([a-z0-9-]+\.)*mangadex\.org\//) }],
    ]);
    expect(onglets).toBe(0);
});

test('une panne ordinaire ne parle pas de vérification', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await simulerSante(page, { oks: 0, fails: 4, streak: 4, error: 'getaddrinfo ENOTFOUND api.mangadex.org' });
    await page.goto('/sources.html');
    await expect(page.locator('.source-card[data-id="mangadex"] .src-sante')).toContainText('Ne répond plus');
    await expect(page.locator('.src-verif', { hasText: 'vérification' })).toHaveCount(0);
});
