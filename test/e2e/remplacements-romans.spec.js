// ROM-11 : renommer un personnage dans tout un roman, depuis la sélection ou
// depuis les réglages de lecture. La source est simulée.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const ID = 'remplacements-romans-e2e';
const CONTENU = `<p>Lin Fung regarda Linda. Lin Fung sourit.</p>
<p>Le vieux maître hocha la tête.</p>`;

test('renommer un personnage : depuis la sélection, puis dans les réglages', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'Roman de test', genres: [], authors: [], cover: '', status: 'ongoing' } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [{ id: 'rr-c1', chapter: '1', title: 'Chapitre 1' }], total: 1 } }));
    await page.route(/\/chapters\/rr-c1\/text/, (r) => r.fulfill({ json: { title: 'Chapitre 1', content: CONTENU } }));
    await page.goto(`/lecture.html?manga=${ID}&chapter=rr-c1&source=novelbin`);
    const texte = page.locator('#novelContent');
    await expect(texte).toContainText('Lin Fung regarda Linda');

    try {
        // Sélectionner « Lin Fung » : « Remplacer… » le renomme dans toute la série.
        await page.locator('#novelContent p').first().evaluate((p) => {
            const t = p.firstChild;
            const r = document.createRange(); r.setStart(t, 0); r.setEnd(t, 8);
            const s = getSelection(); s.removeAllRanges(); s.addRange(r);
        });
        await page.getByRole('button', { name: 'Autres actions' }).click();
        await page.locator('#novelSelBar [data-sel="remplacer"]').click();
        await page.locator('.mh-modal input').fill('Lin Feng');
        await page.locator('.mh-modal [data-act="ok"]').click();
        await expect(texte).toContainText('Lin Feng regarda Linda. Lin Feng sourit.');

        // Les réglages montrent la règle ; on en ajoute une pour la source.
        await page.locator('#btnNovelSettings').click();
        await page.locator('#novelSettings').getByRole('tab', { name: 'Lecture' }).click();
        await expect(page.locator('#nsRemplacer')).toHaveText('Remplacements (2 dans ce chapitre)…');
        await page.locator('#nsRemplacer').click();
        const feuille = page.locator('.mh-feuille');
        await expect(feuille.locator('textarea[name="serie"]')).toHaveValue('Lin Fung → Lin Feng');
        await feuille.locator('textarea[name="source"]').fill('vieux maître = Ancien');
        await feuille.getByRole('button', { name: 'Enregistrer' }).click();
        await expect(feuille).toHaveCount(0);
        await expect(texte).toContainText('Le Ancien hocha la tête.');

        // Une ligne illisible est refusée, sans rien perdre.
        await page.locator('#btnNovelSettings').click();
        await page.locator('#novelSettings').getByRole('tab', { name: 'Lecture' }).click();
        await page.locator('#nsRemplacer').click();
        await feuille.locator('textarea[name="serie"]').fill('Lin Fung');
        await feuille.getByRole('button', { name: 'Enregistrer' }).click();
        await expect(feuille.locator('.nt-erreur')).toHaveText('Ligne illisible : Lin Fung');
        await feuille.locator('textarea[name="serie"]').fill('');
        await feuille.locator('textarea[name="source"]').fill('');
        await feuille.getByRole('button', { name: 'Enregistrer' }).click();
        await expect(texte).toContainText('Lin Fung regarda Linda');
        await expect(texte).toContainText('Le vieux maître');
    } finally {
        // Rien ne reste dans les réglages du compte de test.
        await page.evaluate(() => window.API.me.saveSettings({ remplacementsRomans: null }));
    }
});
