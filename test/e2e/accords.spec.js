// « 1 chapitre(s) » ne s'affiche jamais : le mot suit le nombre.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

test('aucun « (s) » à l’écran, quand la page charge comme quand elle change', async ({ page }) => {
    test.setTimeout(60_000);
    await figer(page, 'light');
    for (const p of ['stats', 'profil', 'bibliotheque', 'downloads', 'catalogue', 'serie?id=ref-0&source=weebcentral', 'recherche']) {
        const [nom, q] = p.split('?');
        await page.goto(`/${nom}.html${q ? '?' + q : ''}`, { waitUntil: 'networkidle' });
        expect(await page.locator('body').evaluate((b) => b.innerText.match(/.{0,30}\d.{0,20}[a-zé]\(s\).{0,20}/g) || []), nom).toEqual([]);
    }
    const rendu = await page.evaluate(async () => {
        const d = document.createElement('div');
        d.innerHTML = '<p><b>1</b> chapitre(s) lu(s)</p><p title="3 page(s)">2 série(s)</p>';
        document.querySelector('main')?.append(d);
        await new Promise((r) => setTimeout(r, 50));
        const avant = d.innerText.trim().split(/\n+/).concat(d.querySelector('[title]')?.getAttribute('title') || '');
        const b = d.querySelector('b'); if (b) b.textContent = '8';
        await new Promise((r) => setTimeout(r, 50));
        return [...avant, d.querySelector('p')?.textContent];
    });
    expect(rendu).toEqual(['1 chapitre lu', '2 séries', '3 pages', '8 chapitres lus']);
});

test('en anglais aussi, et le retour au français garde l’accord', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/bibliotheque.html', { waitUntil: 'networkidle' });
    await page.evaluate(() => { const p = document.createElement('p'); p.id = 'essai'; p.textContent = '1 page(s) manquante(s)'; document.querySelector('main')?.append(p); });
    await expect(page.locator('#essai')).toHaveText('1 page manquante');
    await page.evaluate(() => /** @type {any} */ (window).MH.setLang('en'));
    await expect(page.locator('#essai')).toHaveText('1 missing page');
    await page.evaluate(() => /** @type {any} */ (window).MH.setLang('fr'));
    await expect(page.locator('#essai')).toHaveText('1 page manquante');
});
