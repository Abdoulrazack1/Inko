// SOC-04 : recommander une série à un membre du foyer, depuis la fiche.
// Le foyer et l'envoi sont simulés : rien n'est écrit dans la base de test.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('choisir un membre, écrire un mot, envoyer', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const envois = [];
    await page.route(/\/sources\/[^/]+\/mangas\/rec-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'rec-e2e', title: 'Série à partager', description: '', genres: [], authors: [], cover: '' } }));
    await page.route(/\/mangas\/rec-e2e\/chapters/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
    await page.route(/\/me\/foyer$/, (r) => r.fulfill({ json: { membres: [{ id: 41, nom: 'Alex' }, { id: 42, nom: 'Sam' }] } }));
    await page.route(/\/me\/recommandations$/, (r) => { envois.push(r.request().postDataJSON()); r.fulfill({ status: 201, json: { ok: true } }); });
    await page.goto('/serie.html?id=rec-e2e&source=mangadex');

    await page.locator('#btnMore').click();
    await page.locator('#btnRecommander').click();
    const feuille = page.locator('.mh-feuille');
    await expect(feuille.locator('.mh-feuille-titre')).toHaveText('Recommander « Série à partager »');
    await feuille.locator('#recoQui').selectOption({ label: 'Sam' });
    await feuille.locator('#recoMot').fill('Le chapitre 20 vaut le détour');
    await expect(feuille.locator('#recoCompteur')).toHaveText('29 / 280');
    await feuille.getByRole('button', { name: 'Envoyer' }).click();
    await expect(feuille).toHaveCount(0);
    await expect(page.locator('.mh-toast, .toast').filter({ hasText: 'Recommandée à Sam' }).first()).toBeVisible();
    expect(envois).toEqual([{ destinataire: 42, mangaId: 'rec-e2e', source: 'mangadex', titre: 'Série à partager', mot: 'Le chapitre 20 vaut le détour' }]);
});
