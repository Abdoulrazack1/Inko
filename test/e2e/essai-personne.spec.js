// UXD-30 : cinq tâches, dix questions, un score gardé sur l'appareil.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('faire essayer Inko : le score, puis la moyenne de la version', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#aide');
    await page.locator('#btnEssaiPersonne').click();
    const f = page.locator('.mh-feuille');
    await f.getByRole('button', { name: 'Commencer' }).click();
    for (let i = 0; i < 5; i++) await f.getByRole('button', { name: i === 3 ? 'Abandon' : 'C’est fait' }).click();
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + 'question.png' });
    for (let i = 0; i < 10; i++) {
        await expect(f).toContainText(new RegExp(`${i + 1}\\s+sur\\s+10`));
        await f.getByRole('button', { name: i % 2 ? '2' : '4', exact: true }).click();
    }
    await expect(f.locator('.ep-score strong')).toHaveText('75');
    await expect(f).toContainText(/4 tâches réussies sur 5/);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + 'score.png' });
    await f.getByRole('button', { name: 'Voir tous les essais' }).click();
    await expect(f.locator('.ep-liste li')).toContainText(/75\s*\/\s*100/);
    await f.getByRole('button', { name: 'Effacer les essais' }).click();
    await page.locator('.mh-modal [data-act="ok"]').click();
    await expect(f.locator('.ep-liste')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('inko_essais_personnes'))).toBe('[]');
});
