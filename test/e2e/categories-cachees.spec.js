// CPT-10 : une catégorie qu'on ne voit qu'avec le code du verrou.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('cacher une catégorie, la montrer avec le code, puis la recacher', async ({ page }) => {
    test.setTimeout(90000);
    page.setDefaultTimeout(10000);
    await passerPremierLancement(page, { consentement: true });
    const fav = (id, title, category) => ({ mangaId: id, title, category, source: 'mangadex', status: 'reading', cover: '', addedAt: new Date(2026, 0, 1).toISOString() });
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [fav('a', 'Ouverte', 'Shōnen'), fav('b', 'Secrète', 'Privé'), fav('c', 'Libre', null)] }));
    const ouvrir = async () => { await page.goto('/bibliotheque.html'); await expect(page.locator('#libCats [data-cat="__all"]')).toBeAttached({ timeout: 20000 }); };
    const onglets = () => page.locator('#libCats [data-cat]').evaluateAll((l) => l.map((b) => b.dataset.cat));
    await ouvrir();
    await page.evaluate(() => window.API.me.saveSettings({ libCategories: ['Shōnen', 'Privé'], libCatMasquees: [] }));
    await ouvrir();
    expect(await onglets()).toEqual(['__all', 'Shōnen', 'Privé', '__none']);

    // Sans code sur l'appareil : on ne peut pas cacher.
    await page.locator('#libCatEdit').click();
    const ligne = (c) => page.locator('.lib-catmgr-list li', { hasText: c });
    await ligne('Privé').getByRole('button', { name: 'Cacher' }).click();
    await expect(page.locator('.lib-catmgr-cachees')).toContainText('choisis d’abord un code');
    await expect(page.getByRole('link', { name: 'Choisir un code' })).toHaveAttribute('href', 'parametres.html#cardVerrou');
    await page.getByRole('button', { name: 'Terminé' }).click();

    // Avec un code : la catégorie et sa série disparaissent.
    await page.evaluate(() => window.MH.verrou.definir('1357'));
    await page.locator('#libCatEdit').click();
    const enregistre = page.waitForResponse((r) => r.url().includes('/me/settings') && r.request().method() === 'PUT');
    await ligne('Privé').getByRole('button', { name: 'Cacher' }).click();
    await enregistre;
    await expect(page.locator('.lib-catmgr-list li')).toHaveCount(1);
    await expect(page.locator('.lib-catmgr-cachees')).toContainText('1 catégorie cachée.');
    expect(await onglets()).toEqual(['__all', 'Shōnen', '__none']);
    await expect(page.locator('#libCats [data-cat="__all"] .cnt')).toHaveText('2');
    await expect(page.locator('#libGrid')).not.toContainText('Secrète');

    // Le code les montre, jusqu'au prochain verrouillage.
    await page.getByRole('button', { name: 'Afficher avec le code' }).click();
    const demande = page.getByRole('dialog', { name: 'Catégories cachées' });
    await expect(demande.getByLabel('Code')).toBeFocused();
    await demande.getByLabel('Code').fill('0000');
    await demande.getByRole('button', { name: 'Déverrouiller' }).click();
    await expect(demande.locator('.mh-verrou-erreur')).toHaveText('Code incorrect.');
    await demande.getByLabel('Code').fill('1357');
    await demande.getByRole('button', { name: 'Déverrouiller' }).click();
    await expect(demande).toHaveCount(0);
    expect(await onglets()).toEqual(['__all', 'Shōnen', 'Privé', '__none']);
    await expect(page.locator('#libCats [data-cat="Privé"] .lib-cat-cachee')).toBeAttached();
    await expect(page.locator('#libGrid')).toContainText('Secrète');
    await expect(ligne('Privé').getByRole('button', { name: 'Ne plus cacher' })).toBeVisible();
    await page.getByRole('button', { name: 'Cacher à nouveau' }).click();
    expect(await onglets()).toEqual(['__all', 'Shōnen', '__none']);
    await page.getByRole('button', { name: 'Terminé' }).click();

    // Échap annule la demande du code.
    await page.locator('#libCatEdit').click();
    await page.getByRole('button', { name: 'Afficher avec le code' }).click();
    await expect(page.getByRole('dialog', { name: 'Catégories cachées' }).getByLabel('Code')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Catégories cachées' })).toHaveCount(0);
    expect(await onglets()).toEqual(['__all', 'Shōnen', '__none']);
    await page.getByRole('button', { name: 'Terminé' }).click();

    // Un autre appareil du même compte : la liste suit le compte.
    await page.evaluate(() => { localStorage.removeItem('inko_verrou'); sessionStorage.clear(); });
    await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('mh_prefs') || '{}'); delete p.libCatMasquees; localStorage.setItem('mh_prefs', JSON.stringify(p)); });
    await ouvrir();
    expect(await onglets()).toEqual(['__all', 'Shōnen', '__none']);
    await page.evaluate(() => window.API.me.saveSettings({ libCategories: [], libCatMasquees: [] }));
});
