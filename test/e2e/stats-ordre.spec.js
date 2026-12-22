// UXD-38 : les statistiques montrent les chiffres d'abord ; un objectif se lit, et s'ouvre pour se régler.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

test('au téléphone : les six chiffres, puis l’année arrivée sur aujourd’hui', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await figer(page, 'light');
    await page.goto('/stats.html', { waitUntil: 'load' });
    await expect(page.locator('.st-card')).toHaveCount(6);
    const bas = await page.locator('.st-card').last().evaluate((e) => e.getBoundingClientRect().bottom);
    expect(bas).toBeLessThan(400);
    expect(await page.locator('.hm').evaluate((e) => e.scrollLeft + e.clientWidth >= e.scrollWidth - 1)).toBe(true);
    const ordre = await page.locator('#stBody [data-bloc]').evaluateAll((es) => es.map((e) => e.dataset.bloc));
    expect(ordre.slice(0, 3)).toEqual(['totaux', 'calendrier', 'objectifs']);
});

test('régler l’objectif : le champ s’ouvre, Entrée enregistre et l’avancée suit', async ({ page }) => {
    await figer(page, 'dark');
    await page.goto('/stats.html', { waitUntil: 'load' });
    await expect(page.locator('#goalInput')).toBeHidden();
    await page.getByRole('button', { name: 'Modifier : Objectif de la semaine' }).click();
    await expect(page.locator('#goalInput')).toBeFocused();
    await page.locator('#goalInput').fill('5');
    await page.keyboard.press('Enter');
    await expect(page.locator('#goalLabel')).toContainText('/ 5 chapitre');
    await expect(page.locator('#goalInput')).toBeHidden();
    await page.getByRole('button', { name: /^Fixer : Défi de lecture/ }).click();
    await page.locator('#yearInput').fill('100');
    await page.locator('#yearForm button').click();
    await expect(page.locator('#yearLabel')).toContainText('/ 100 chapitre');
});
