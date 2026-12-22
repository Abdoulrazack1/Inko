// UXD-25 : dans l'application Windows, un chapitre se lit dans sa propre fenêtre.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

/** L'application Windows, côté page : les commandes appelées sont notées. */
async function application(page) {
    await page.addInitScript(() => {
        window.__appels = [];
        let aPart = false;
        window.__TAURI__ = {
            window: { getCurrentWindow: () => ({}) },
            event: { listen: async () => {} },
            core: { invoke: async (cmd, args) => {
                window.__appels.push([cmd, args]);
                if (cmd === 'definir_lecteur_a_part') aPart = args.actif;
                if (/lecteur_a_part$/.test(cmd)) return aPart;
                return cmd === 'ouvertures_en_attente' ? [] : null;
            } },
        };
    });
    await passerPremierLancement(page, { consentement: true });
}
const appels = (page, cmd) => page.evaluate((c) => window.__appels.filter((a) => a[0] === c).map((a) => a[1]), cmd);

test('clic droit sur un chapitre, puis la fiche à jour au retour', async ({ page }) => {
    await application(page);
    await page.route(/\/sources\/[^/]+\/mangas\/clic-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'clic-e2e', title: 'Clic', description: '', genres: [], authors: [], cover: '' } }));
    const results = [2, 1].map((n) => ({ id: 'cd' + n, chapter: n, title: 'Titre ' + n, lang: 'fr', pages: 20, publishedAt: '2026-01-01' }));
    await page.route(/\/mangas\/clic-e2e\/chapters/, (r) => r.fulfill({ json: { results, total: 2 } }));
    await page.goto('/serie.html?id=clic-e2e&source=mangadex');
    await page.locator('[data-tab="chapitres"]').click();
    await page.waitForFunction(() => window.MH.lireAPart);
    await page.locator('.chapter-row').first().click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Ouvrir dans un nouvel onglet' })).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Lire dans une autre fenêtre' }).click();
    const [demande] = await appels(page, 'ouvrir_lecteur');
    expect(demande.adresse).toMatch(/^\/?chapitre\.html\?manga=clic-e2e&chapter=cd2/);

    // On écrit : la page attend. On n'écrit plus : elle se met à jour.
    await page.evaluate(() => { window.__avant = true; const i = document.createElement('input'); i.id = 'saisie'; document.body.append(i); i.focus(); window.dispatchEvent(new Event('inko:lecteur-ferme')); });
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__avant)).toBe(true);
    await page.evaluate(() => { document.getElementById('saisie').remove(); window.dispatchEvent(new Event('inko:lecteur-ferme')); });
    await page.waitForFunction(() => !window.__avant);
});

test('Paramètres : toujours lire à part', async ({ page }) => {
    await application(page);
    await page.goto('/parametres.html#lecture');
    const bouton = page.locator('#tglLecteurAPart');
    await page.locator('#desktopCard').waitFor({ state: 'attached' });
    await page.waitForFunction(() => !document.getElementById('rowLecteurAPart').hidden);
    await page.evaluate(() => document.getElementById('tglLecteurAPart').click());
    await expect(bouton).toHaveClass(/\bon\b/);
    expect(await appels(page, 'definir_lecteur_a_part')).toEqual([{ actif: true }]);
});

for (const adresse of ['/bibliotheque.html', '/accueil.html', '/parametres.html']) {
    test(`à 720 px de large, rien ne passe sous les boutons de fenêtre (${adresse})`, async ({ page }) => {
        await application(page);
        await page.setViewportSize({ width: 720, height: 800 });
        await page.goto(adresse, { waitUntil: 'load' });
        await page.locator('.site-header').waitFor();
        await page.locator('#inko-titlebar').waitFor();
        const barre = await page.locator('#inko-titlebar').boundingBox(), entete = await page.locator('.site-header').boundingBox();
        expect(entete.y).toBeGreaterThanOrEqual(barre.y + barre.height);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (process.env.ZZ) await page.screenshot({ path: `/tmp/f720-${adresse.slice(1, 5)}.png` });
    });
}
