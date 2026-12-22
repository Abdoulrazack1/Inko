// BIB-21 : « Me le rappeler » sur la fiche d'une série. Le favori et les
// réponses du hub sont simulés : rien n'est écrit dans la base de test.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('poser un rappel à date, le remplacer par un seuil de chapitres, puis le retirer', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    let rappel = null;
    const envois = [];
    await page.route(/\/sources\/[^/]+\/mangas\/rap-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'rap-e2e', title: 'Série à reprendre', description: '', genres: [], authors: [], cover: '' } }));
    await page.route(/\/mangas\/rap-e2e\/chapters/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [{ mangaId: 'rap-e2e', source: 'mangadex', title: 'Série à reprendre', status: 'paused', rappel }] }));
    await page.route(/\/me\/favorites\/rap-e2e\/rappel$/, (r) => {
        const m = r.request().method();
        envois.push([m, m === 'PUT' ? r.request().postDataJSON() : null]);
        if (m === 'DELETE') { rappel = null; return r.fulfill({ json: { ok: true, rappel: null } }); }
        const b = r.request().postDataJSON();
        rappel = b.jours ? { le: new Date(Date.now() + b.jours * 86400000).toISOString(), chapitres: null } : { le: null, chapitres: b.chapitres };
        return r.fulfill({ json: { ok: true, rappel } });
    });
    await page.goto('/serie.html?id=rap-e2e&source=mangadex');

    const ouvrirMenu = async () => {
        await page.locator('#btnFavorite').click();
        await expect(page.locator('#btnRappel')).toBeVisible();
    };
    await ouvrirMenu();
    await expect(page.locator('#btnRappel .serie-pop-val')).toHaveText('Aucun');
    await page.locator('#btnRappel').click();
    const feuille = page.locator('.mh-feuille');
    await expect(feuille.locator('.mh-feuille-titre')).toHaveText('Me rappeler « Série à reprendre »');
    await feuille.getByRole('button', { name: 'Dans deux semaines' }).click();
    await expect(feuille).toHaveCount(0);
    await expect.poll(() => envois.at(-1)).toEqual(['PUT', { jours: 14 }]);
    await expect(page.locator('#btnRappel .serie-pop-val')).toHaveText(/^Le /);

    // Un second choix remplace le premier.
    await page.reload();
    await ouvrirMenu();
    await expect(page.locator('#btnRappel .serie-pop-val')).toHaveText(/^Le /);
    await page.locator('#btnRappel').click();
    await expect(page.locator('.mh-feuille .rappel-actuel')).toContainText('Rappel prévu');
    await page.locator('.mh-feuille').getByRole('button', { name: 'Quand 10 chapitres attendent' }).click();
    await expect.poll(() => envois.at(-1)).toEqual(['PUT', { chapitres: 10 }]);
    await expect(page.locator('#btnRappel .serie-pop-val')).toHaveText('À 10 chapitres non lus');

    await page.reload();
    await ouvrirMenu();
    await page.locator('#btnRappel').click();
    await page.locator('.mh-feuille').getByRole('button', { name: 'Retirer le rappel' }).click();
    await expect.poll(() => envois.at(-1)).toEqual(['DELETE', null]);
    await expect(page.locator('#btnRappel .serie-pop-val')).toHaveText('Aucun');
});
