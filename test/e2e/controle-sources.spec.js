// SRC-11 : le contrôle quotidien des sources, sur la page Sources.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('le dernier contrôle se lit, et un administrateur le relance', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const il_y_a_3h = Date.now() - 3 * 3600e3;
    let lance = 0;
    let relectures = 0;
    await page.route(/\/api\/extensions\/controle$/, (r) => {
        if (r.request().method() === 'POST') {
            lance++;
            return r.fulfill({ status: 202, json: { enCours: true } });
        }
        // Le contrôle dure : la première relecture le dit encore en cours.
        if (lance && ++relectures > 1) {
            return r.fulfill({ json: { enCours: false, rapport: { le: Date.now(), sources: [{ id: 'a', nom: 'Alpha', etat: 'ok' }, { id: 'b', nom: 'Bêta', etat: 'ok' }] } } });
        }
        return r.fulfill({ json: { enCours: !!lance, rapport: { le: il_y_a_3h, sources: [
            { id: 'a', nom: 'Alpha', etat: 'ok', cause: null },
            { id: 'b', nom: 'Bêta', etat: 'panne', cause: 'Le site refuse l’accès (403).' },
        ] } } });
    });
    await page.goto('/sources.html');
    const zone = page.locator('#controle');
    await expect(zone.locator('#controleEtat')).toHaveText('Dernier contrôle il y a 3 h : 1 source sur 2 sans réponse.');
    await expect(zone.locator('#controleListe li')).toHaveText(['BêtaLe site refuse l’accès (403).']);
    await zone.getByRole('button', { name: 'Contrôler maintenant' }).click();
    await expect(zone.locator('#controleEtat')).toContainText('Contrôle en cours');
    await expect(zone.locator('#controleEtat')).toHaveText('Dernier contrôle à l’instant : les 2 sources ont répondu.');
    await expect(zone.locator('#controleListe li')).toHaveCount(0);
    expect(lance).toBe(1);
});
