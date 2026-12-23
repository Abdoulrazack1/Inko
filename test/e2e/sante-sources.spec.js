// SRC-06 : historique de santé d'une source — sept jours, et la dernière panne en clair.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('la page Sources montre sept jours de disponibilité et la cause de la dernière panne', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const jour = (dispo, n = 10) => ({ oks: dispo == null ? 0 : Math.round(n * dispo / 100), fails: dispo == null ? 0 : n - Math.round(n * dispo / 100), vides: 0, dispo });
    await page.route(/\/api\/extensions\/health(\?|$)/, async (r) => {
        const reel = await (await r.fetch()).json();
        for (const s of reel) {
            // Les essais précédents peuvent avoir laissé la vraie source en panne (pas de
            // réseau, site qui refuse) : une panne EN COURS cache « Dernière panne ».
            if (s.id === 'mangadex') Object.assign(s, { okAt: Date.now(), failAt: null, error: null, streak: 0, pauseMs: 0 });
            s.historique = s.id === 'mangadex' ? {
                jours: [jour(100), jour(null), jour(100), jour(50), jour(100), jour(0), jour(90)],
                dispo: 77.8,
                dernierePanne: { at: Date.now() - 3 * 3600000, cause: 'Le site refuse l’accès (403).' },
            } : null;
        }
        return r.fulfill({ json: reel });
    });
    await page.goto('/sources.html');
    const carte = page.locator('.source-card[data-id="mangadex"]');
    await expect(page.locator('.source-card .src-histo')).toHaveCount(1);   // les autres n'ont pas encore servi
    await expect(carte.getByRole('img', { name: 'Disponibilité sur 7 jours : 77,8 %' })).toBeVisible();
    await carte.getByRole('button', { name: 'MangaDex', exact: true }).click();
    const fiche = page.locator('.fs-sante'), histo = fiche.locator('.src-histo');
    await expect(histo.locator('.src-jour')).toHaveCount(7);
    await expect(histo.locator('.src-jour-ko')).toHaveCount(2);
    await expect(histo.locator('.src-jour-vide')).toHaveCount(1);
    await expect(fiche.locator('.fs-taux')).toHaveText('77,8 % de réussite sur 7 jours');
    await expect(fiche.locator('.fs-panne')).toHaveText('Dernière panne il y a 3 h : Le site refuse l’accès (403).');
});
