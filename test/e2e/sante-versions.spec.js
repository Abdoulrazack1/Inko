// HUB-06 / PAGE-19, HUB-03, PAGE-20, DS-08.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

test('réglages : vérifier et réparer dit ce qui a été fait', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await passerPremierLancement(page, { consentement: true });
    let passe = 0;
    await page.route('**/api/instance/reparer', (r) => (passe++ === 0 ? r.abort() : r.fulfill({ json: { etapes: [
        { id: 'base', etat: 'ok' }, { id: 'sauvegarde', etat: 'repare', comptes: 1 }, { id: 'couvertures', etat: 'ok' },
        { id: 'sources', etat: 'attention', revenues: ['Une'], muettes: [{ nom: '<i>Deux</i>', cause: 'certificat' }] }, { id: 'futur', etat: 'ok' }] } })));
    await page.goto('/parametres.html#hub');
    await page.locator('#btnSante').click();
    await page.locator('.mh-bandeau-action').click();
    const lignes = page.locator('#santeResultat li');
    await expect(lignes.filter({ hasText: 'Sources' })).toContainText('De nouveau joignable(s) : Une. Sans réponse : <i>Deux</i> (certificat refusé).');
    await expect(lignes.filter({ hasText: 'Sauvegardes' })).toHaveClass('repare');
    await page.locator('#btnSante').scrollIntoViewIfNeeded();
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
});

test('quoi de neuf : annoncé une fois après une mise à jour, jamais au premier lancement', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/accueil.html');
    await page.waitForFunction(async () => (await caches.keys()).some((k) => /^inko-\d/.test(k)));
    await expect.poll(() => page.evaluate(() => localStorage.getItem('inko_version_vue'))).toMatch(/^\d/);
    await expect(page.locator('#mh-bandeau', { hasText: 'est installé.' })).toHaveCount(0);
    await page.evaluate(() => localStorage.setItem('inko_version_vue', '1.0.0'));
    await page.reload();
    await page.getByRole('button', { name: 'Quoi de neuf' }).click();
    await expect(page).toHaveURL(/versions/);
    await expect(page.locator('.ve-ici')).toHaveCount(1);
    await expect(page.locator('.ve-version')).toHaveCount(3);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE.replace('.png', '-2.png') });
    await page.locator('#veSuite').click();
    await expect(page.locator('.ve-version').nth(3)).toBeFocused();
});

test('AniList : un refus est dit en français, avec de quoi réessayer', async ({ page }) => {
    await page.route('**/api/anilist/config', (r) => r.fulfill({ json: { configured: true, clientId: '7', authorizeBase: 'https://anilist.co/api/v2/oauth/authorize' } }));
    await page.goto('/anilist.html?error=access_denied&error_description=The+user+denied');
    await expect(page.locator('#m')).toHaveText("Tu as refusé l'autorisation sur AniList. Ton compte Inko n'a pas été modifié.");
    await expect(page.locator('#reessayer')).toHaveAttribute('href', 'https://anilist.co/api/v2/oauth/authorize?client_id=7&response_type=token');
    await page.goto('/anilist.html?error=constructor');
    await expect(page.locator('#m')).toContainText("n'a pas donné l'autorisation");
});

test('les messages s’empilent au lieu de se recouvrir', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/confidentialite.html');
    await page.waitForFunction(() => window.MH?.toast);
    await page.evaluate(() => ['un', 'deux', 'deux', 'trois', 'quatre'].forEach((m) => MH.toast(m, 4000)));
    const t = page.locator('.toast');
    await expect(t).toHaveText(['deux', 'trois', 'quatre']);
    await page.waitForTimeout(500);
    const b = await t.evaluateAll((l) => l.map((x) => x.getBoundingClientRect()).map((r) => [r.top, r.bottom]));
    expect(b[0][1]).toBeLessThanOrEqual(b[1][0]);
    expect(b[1][1]).toBeLessThanOrEqual(b[2][0]);
    const barre = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--mh-barre-onglets')) || 0);
    expect(b[2][1]).toBeLessThanOrEqual(844 - barre);
});
