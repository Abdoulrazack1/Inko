'use strict';
// FON-05 : deux routes du serveur qui n'avaient pas d'écran.
const { test, expect } = require('@playwright/test');
const { ouvrir } = require('../helpers/e2e');

// Le service worker répondrait avant les réponses simulées.
test.use({ serviceWorkers: 'block' });

test('la fiche retrouve les positions précédentes', async ({ page }) => {
    // La série est inventée ; la progression, elle, passe par le vrai serveur.
    await page.route(/\/api\/.*\/mangas\/m-positions\/chapters/, (r) => r.fulfill({ json: { results: [
        { id: 'c300', chapter: '300', title: '', lang: 'fr' }, { id: 'c1', chapter: '1', title: '', lang: 'fr' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-positions(\?|$)/, (r) => r.fulfill({ json: { id: 'm-positions', title: 'Positions', tags: [], source: 'mangadex' } }));
    await ouvrir(page, '/accueil.html');
    await page.evaluate(async () => {
        const p = (chapterId, chapter) => window.API.me.setProgress('m-positions', { chapterId, chapter, page: 1, source: 'mangadex' });
        await p('c300', 300);
        await p('c1', 1);          // le chapitre ouvert par erreur
    });
    await page.goto('/serie.html?id=m-positions&src=mangadex');
    const bloc = page.locator('#positions');
    await bloc.locator('summary').click();
    await expect(bloc.locator('a')).toHaveText(['Chapitre 300']);
    expect(await bloc.locator('a').getAttribute('href')).toContain('c300');
});

test('changer son mot de passe : absent en mode local, et une erreur ne déconnecte pas', async ({ page }) => {
    await ouvrir(page, '/parametres.html#compte');
    await expect(page.locator('#inpUsername')).toBeVisible();
    await expect(page.locator('#formMotDePasse')).toHaveCount(0);

    // Instance à plusieurs comptes : seules ces deux réponses sont simulées.
    await page.route('**/api/auth/providers', (r) => r.fulfill({ json: { motDePasse: true } }));
    await page.route('**/api/auth/password', (r) => {
        const bon = r.request().postDataJSON().currentPassword === 'bon';
        return r.fulfill(bon ? { json: { ok: true } } : { status: 403, json: { error: 'Mot de passe actuel incorrect' } });
    });
    await page.reload();
    const form = page.locator('#formMotDePasse');
    const ouvre = page.getByRole('button', { name: 'Changer le mot de passe' });
    await expect(form).toBeHidden();
    await ouvre.click();
    await expect(ouvre).toHaveAttribute('aria-expanded', 'true');
    await expect(form.locator('#mdpActuel')).toBeFocused();
    await form.locator('#mdpActuel').fill('faux');
    await form.locator('#mdpNouveau').fill('une phrase bien longue');
    await form.locator('button').click();
    await expect(page.locator('#mdpMessage')).toHaveText('Mot de passe actuel incorrect');
    expect(await page.evaluate(() => window.API.isLoggedIn())).toBe(true);
    await form.locator('#mdpActuel').fill('bon');
    await form.locator('button').click();
    await expect(page.locator('#mdpMessage')).toContainText('Mot de passe changé');
    await expect(page.locator('#mdpNouveau')).toHaveValue('');
});
