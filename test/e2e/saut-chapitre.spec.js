// FIC-06 : sur une série de 1 000 chapitres, un numéro suivi d'Entrée mène
// au chapitre dans la liste virtualisée ; un numéro absent mène au plus proche.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('taper un numéro et Entrée mène au chapitre', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/sources\/[^/]+\/mangas\/saut-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'saut-e2e', title: 'Série très longue', description: '', genres: [], authors: [], cover: '' } }));
    const results = Array.from({ length: 1000 }, (_, i) => 1000 - i).filter((n) => n !== 640)
        .map((n) => ({ id: 'sc' + n, chapter: n, title: '', lang: 'fr', pages: 20 }));
    await page.route(/\/mangas\/saut-e2e\/chapters/, (r) => r.fulfill({ json: { results, total: results.length } }));
    await page.goto('/serie.html?id=saut-e2e&source=mangadex');
    await page.locator('[data-tab="chapitres"]').click();
    await expect(page.locator('#chapCount')).toHaveText('999');
    // La liste est virtualisée : le chapitre 512 n'est pas posé.
    expect(await page.locator('.chapter-row').count()).toBeLessThan(200);
    await expect(page.locator('[data-chap="sc512"]')).toHaveCount(0);

    const champ = page.locator('#chapSearch');
    await champ.fill('512');
    await champ.press('Enter');
    const rangee = page.locator('[data-chap="sc512"]');
    await expect(rangee).toBeInViewport();
    await expect(rangee).toHaveClass(/chapter-row--saut/);
    await expect(rangee).toBeFocused();
    await expect(page.locator('#chapSautInfo')).toHaveText('Chapitre 512');
    await expect(champ).toHaveValue('');
    await expect(page.locator('#chapCount')).toHaveText('999');

    // Numéro absent : le plus proche, et la page le dit.
    await champ.fill('640');
    await champ.press('Enter');
    await expect(page.locator('#chapSautInfo')).toHaveText(/Pas de chapitre 640\s: le plus proche est le 6(39|41)/);
    await expect(page.locator('.chapter-row--saut')).toBeInViewport();

    // Un défilement encore en route emporte la page : elle revient au chapitre.
    await champ.fill('300');
    await page.evaluate(() => document.querySelector('#chapSearch')?.addEventListener('keydown', () => setTimeout(() => window.scrollTo({ top: 0, behavior: 'instant' }), 90), { once: true }));
    await champ.press('Enter');
    await expect(page.locator('#chapSautInfo')).toHaveText('Chapitre 300');
    await page.waitForTimeout(700);
    await expect(page.locator('.chapter-row--saut')).toBeInViewport();

    // Un texte filtre comme avant.
    await champ.fill('99');
    await expect(page.locator('#chapCount')).toHaveText('19');
});
