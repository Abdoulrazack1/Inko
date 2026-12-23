// SRC-03 : chercher et filtrer les extensions, lire leur journal des versions.
// La liste et la santé sont simulées ; le journal vient du vrai hub.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const SOURCES = [
    { id: 'sushiscan', name: 'SushiScan', lang: 'fr', type: 'manga', version: '1.2.1', contenu: 'mixte', description: 'Scans en français', capabilities: [] },
    { id: 'royalroad', name: 'Royal Road', lang: 'en', type: 'novel', version: '1.2.2', contenu: 'sur', description: 'Web novels', capabilities: [] },
    { id: 'chireads', name: 'Chireads', lang: 'fr', type: 'novel', version: '1.2.3', contenu: 'sur', description: 'Romans traduits', capabilities: [] },
];

test('filtrer par texte, type, contenu et état ; voir les versions', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route('**/api/sources', (r) => r.fulfill({ json: SOURCES }));
    await page.route('**/api/extensions/health', (r) => r.fulfill({ json: [
        { id: 'sushiscan', oks: 10, fails: 0, streak: 0 }, { id: 'royalroad', oks: 0, fails: 4, streak: 4 },
    ] }));
    await page.goto('/sources.html');
    const cartes = page.locator('#sourcesGrid .source-card[data-langue]:visible');
    await expect(cartes).toHaveCount(3, { timeout: 20000 });
    await expect(page.locator('.source-card[data-id="sushiscan"] .source-contenu-mixte')).toHaveText('+18 à part');

    const nom = (l) => l.evaluateAll((x) => x.map((c) => c.dataset.id));
    const types = page.getByRole('group', { name: 'Type' });
    await expect(types.getByRole('button')).toHaveText(['Tout 3', 'Mangas 1', 'Romans et livres 2']);
    await types.getByRole('button', { name: 'Romans et livres' }).click();
    await expect(types.getByRole('button', { name: 'Romans et livres' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => nom(cartes)).toEqual(['royalroad', 'chireads']);
    await expect(page.locator('#bfCompte')).toHaveText('2 sur 3');
    await page.locator('#bfLangue').selectOption('fr');
    await expect.poll(() => nom(cartes)).toEqual(['chireads']);
    await types.getByRole('button', { name: 'Tout' }).click();
    await page.locator('#bfLangue').selectOption('');
    await page.locator('#bfSante').selectOption('ko');
    await expect.poll(() => nom(cartes)).toEqual(['royalroad']);
    await page.locator('#bfSante').selectOption('');
    await page.locator('#bfContenu').selectOption('adulte');
    await expect(page.locator('.boutique-vide')).toHaveText('Aucune extension ne correspond à ces filtres.');
    await page.locator('#bfContenu').selectOption('');
    await page.locator('#bfTexte').fill('romans traduits');
    await expect.poll(() => nom(cartes)).toEqual(['chireads']);

    await page.locator('.source-card').getByRole('button', { name: 'Chireads', exact: true }).click();
    await page.getByRole('dialog', { name: 'Chireads' }).getByRole('button', { name: 'Versions' }).click();
    const feuille = page.locator('.mh-feuille').last();
    await expect(feuille).toContainText('Versions de Chireads');
    await expect(feuille.locator('.versions-installee h3')).toContainText('v1.2.3');
    await expect(feuille.locator('.versions-liste > li')).not.toHaveCount(0);
});
