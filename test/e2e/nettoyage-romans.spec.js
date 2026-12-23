// ROM-08 : dans le lecteur de romans, les publicités et notes de la source
// sont retirées ; une règle à soi masque un passage dans toute la série.
// La source est simulée.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const ID = 'nettoyage-romans-e2e';
const CONTENU = `<p>Le vent se leva sur la plaine.</p>
<p>Read the latest chapters at novelbin.com</p>
<p>Translator: Lune</p>
<p>[Rejoignez notre groupe de traduction]</p>
<p>Elle reprit sa route vers le nord.</p>`;

test('les publicités connues partent, une règle à soi masque le reste', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'Roman de test', genres: [], authors: [], cover: '', status: 'ongoing' } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [{ id: 'nr-c1', chapter: '1', title: 'Chapitre 1' }], total: 1 } }));
    await page.route(/\/chapters\/nr-c1\/text/, (r) => r.fulfill({ json: { title: 'Chapitre 1', content: CONTENU } }));
    await page.goto(`/lecture.html?manga=${ID}&chapter=nr-c1&source=novelbin`);
    const texte = page.locator('#novelContent');
    await expect(texte).toContainText('Le vent se leva');
    await expect(texte).not.toContainText('novelbin.com');
    await expect(texte).not.toContainText('Translator');
    await expect(texte).toContainText('Rejoignez notre groupe');

    // Sélectionner la ligne restante : « Masquer ce passage » la retire pour la série.
    await page.locator('#novelContent p', { hasText: 'Rejoignez' }).evaluate((p) => {
        const r = document.createRange(); r.selectNodeContents(p);
        const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    });
    await page.getByRole('button', { name: 'Autres actions' }).click();
    await page.locator('#novelSelBar [data-sel="masquer"]').click();
    await expect(texte).not.toContainText('Rejoignez notre groupe');
    await expect(texte).toContainText('Elle reprit sa route');

    // Les réglages disent ce qui est parti, et la règle se retire.
    await page.locator('#btnNovelSettings').click();
    await page.getByRole('tab', { name: 'Lecture' }).click();
    await expect(page.locator('#nsNetVal')).toHaveText('3 retirés');
    await page.locator('#nsNettoyage').click();
    const feuille = page.locator('.mh-feuille');
    await expect(feuille.locator('textarea[name="serie"]')).toHaveValue('[Rejoignez notre groupe de traduction]');
    await feuille.locator('textarea[name="serie"]').fill('');
    await feuille.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(feuille).toHaveCount(0);
    await expect(texte).toContainText('Rejoignez notre groupe');
    // Rien ne reste dans les réglages du compte de test.
    await page.evaluate(() => window.API.me.saveSettings({ nettoyageRomans: null }));
});
