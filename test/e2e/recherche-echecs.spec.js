// Des sources tombées : une ligne au-dessus des résultats, le détail à la demande.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const SOURCES = ['Alpha', 'Bravo', 'Charlie', 'Delta'].map((name) => ({ id: name.toLowerCase(), name, lang: 'fr', type: 'manga', enabled: true, capabilities: ['search'] }));

/** @param {string[]} enPanne noms des sources qui échouent, modifiable en route */
async function ouvrir(page, enPanne) {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: SOURCES }));
    await page.route(/\/api\/.*[?&]q=/, (r) => {
        const u = r.request().url();
        const s = SOURCES.find((x) => u.includes(x.id));
        if (!s) return r.fulfill({ json: { results: [] } });
        if (enPanne.includes(s.id)) return r.fulfill({ status: 502, json: { error: 'Request failed with status code 403' } });
        return r.fulfill({ json: { results: [{ id: 'x-' + s.id, title: 'Lune ' + s.name, source: s.id }] } });
    });
    await page.goto('/recherche.html?q=lune', { waitUntil: 'load' });
}

test('trois sources en échec : une ligne, le détail au clic, un seul bouton pour tout relancer', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const enPanne = ['bravo', 'charlie', 'delta'];
    await ouvrir(page, enPanne);
    const bandeau = page.locator('.se-fail');
    await expect(bandeau).toContainText('3 sources n’ont pas répondu');
    await expect(bandeau).toContainText('La liste est incomplète');
    expect((await bandeau.boundingBox()).height).toBeLessThan(90);
    await expect(bandeau.getByRole('button', { name: 'Réessayer Bravo' })).toBeHidden();

    await bandeau.locator('summary').click();
    await expect(bandeau.getByRole('listitem')).toHaveCount(3);
    await expect(bandeau.getByRole('listitem').first()).toContainText('Accès refusé par le site');

    // Une seule relancée : le détail reste ouvert, la ligne compte deux sources.
    enPanne.splice(0, 1);
    await bandeau.getByRole('button', { name: 'Réessayer Bravo' }).click();
    await expect(bandeau).toContainText('2 sources n’ont pas répondu');
    await expect(bandeau.locator('details')).toHaveAttribute('open', '');

    enPanne.length = 0;
    await bandeau.getByRole('button', { name: 'Réessayer', exact: true }).click();
    await expect(bandeau).toHaveCount(0);
    await expect(page.locator('.se-grid')).toContainText('Lune Delta');
});

test('aucune source n’a répondu : la page ne conclut pas que le titre n’existe pas', async ({ page }) => {
    const enPanne = SOURCES.map((s) => s.id);
    await ouvrir(page, enPanne);
    const vide = page.locator('.se-empty');
    await expect(vide).toContainText('Aucune source n’a répondu');
    // Un seul « Réessayer », et rien à filtrer ni à enregistrer.
    await expect(page.locator('.se-fail-tout')).toHaveCount(0);
    await expect(page.locator('[data-se-enregistrer]')).toHaveCount(0);
    await expect(page.locator('#seSub')).toBeEmpty();
    enPanne.length = 0;
    await vide.getByRole('button', { name: 'Réessayer' }).click();
    await expect(page.locator('.se-card, .se-meilleur')).toHaveCount(4);
});
