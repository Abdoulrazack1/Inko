// DEC-03 : la page d'un auteur, toutes sources réunies.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const src = (id, name) => ({ id, name, type: 'manga', capabilities: ['search'] });
const PAR_SOURCE = {
    alpha: [
        { id: 'a1', title: 'Lame du Nord', author: 'Mori Aki', year: 2012 },
        { id: 'a2', title: 'Mori Aki, carnets', author: 'Quelqu’un d’autre', year: 2020 },
    ],
    beta: [
        { id: 'b1', title: 'LAME DU NORD', authors: ['Aki Mori'], year: 2012 },
        { id: 'b2', title: 'Ciel de cendres', authors: ['Aki MORI', 'Ren Sato'], year: 2021, status: 'ongoing' },
    ],
};

test('ses œuvres seulement, une carte par œuvre, la plus récente d’abord', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const demandes = [];
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [src('alpha', 'Alpha'), src('beta', 'Beta')] }));
    await page.route(/\/api\/sources\/[^/]+\/mangas\/search/, (r) => {
        const u = new URL(r.request().url()), id = u.pathname.match(/sources\/([^/]+)/)[1];
        demandes.push(id + ':' + u.searchParams.get('q'));
        return r.fulfill({ json: { results: PAR_SOURCE[id] || [], total: 2 } });
    });
    await page.goto('/auteur.html?nom=Mori%20Aki');
    await expect(page.locator('h1')).toHaveText('Mori Aki');
    await expect(page.locator('#auEtat')).toHaveText('2 œuvres sur 2 sources.');
    await expect(page.locator('.au-carte .se-title')).toHaveText(['Ciel de cendres', 'Lame du Nord']);
    await expect(page.locator('.au-carte').nth(1).locator('.se-src-chip')).toHaveText(['Alpha', 'Beta']);
    expect(demandes.sort()).toEqual(['alpha:Mori Aki', 'beta:Mori Aki']);
    await expect(page.locator('#auRecherche')).toHaveAttribute('href', 'recherche.html?q=Mori%20Aki');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('la fiche série y mène, et un nom inconnu le dit', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [src('alpha', 'Alpha')] }));
    await page.route(/\/api\/sources\/[^/]+\/mangas\/search/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
    await page.route(/\/sources\/[^/]+\/mangas\/au-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'au-e2e', title: 'Série', author: 'Nom Inconnu', description: '', genres: [], authors: ['Nom Inconnu'], cover: '' } }));
    await page.route(/\/mangas\/au-e2e\/chapters/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
    await page.goto('/serie.html?id=au-e2e&source=alpha');
    const lien = page.locator('a.serie-auteur');
    await expect(lien).toBeVisible();
    await expect(lien).toHaveAttribute('href', 'auteur.html?nom=Nom%20Inconnu');
    await page.goto('/auteur.html?nom=Nom%20Inconnu');
    await expect(page.locator('.mh-vide-titre')).toHaveText('Aucune œuvre trouvée');
    await expect(page.getByRole('link', { name: 'Chercher ce nom dans les titres' })).toBeVisible();
});

test('UXD-93, DEC-14 : ses couvertures en éventail, et une alerte qui se pose et se retire', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [src('alpha', 'Alpha'), src('beta', 'Beta')] }));
    const COULEUR = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><rect width="20" height="30" fill="#2a5a8a"/></svg>')}`;
    await page.route(/\/api\/sources\/[^/]+\/mangas\/search/, (r) => r.fulfill({ json: { results: [2012, 2016, 2021].map((year, i) => ({ id: 'e' + i, title: 'Œuvre ' + i, author: 'Mori Aki', year, cover: COULEUR })) } }));
    await page.route(/\/me\/settings$/, (r) => (r.request().method() === 'PUT' ? r.fulfill({ json: { ok: true } }) : r.continue()));
    await page.goto('/auteur.html?nom=Mori%20Aki');
    await expect(page.locator('#auFaits')).toHaveText(/3 œuvres\s+2012 – 2021 années/);
    await expect(page.locator('#auUne .ev-carte')).toHaveCount(3);
    const alerte = page.getByRole('button', { name: 'Me prévenir des nouveautés' });
    await alerte.click();
    await expect(page.locator('#auSuivre')).toHaveText(/Alerte active/);
    await expect(page.locator('#auSuivre')).toHaveAttribute('aria-pressed', 'true');
    const r = await page.evaluate(() => window.UserData.getRecherches()[0]);
    expect([r.nom, r.alerte, r.vus.length]).toEqual(['Mori Aki', true, 3]);
    await page.locator('#auSuivre').click();
    await expect(alerte).toBeVisible();
    expect(await page.evaluate(() => window.UserData.getRecherches().length)).toBe(0);
});

test('UXD-111 : trier, et ne montrer que celles qu’on n’a pas', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    let demandes = 0;
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [src('alpha', 'Alpha')] }));
    await page.route(/\/api\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [{ mangaId: 'o1', title: 'Baleine', source: 'alpha' }] }));
    await page.route(/\/api\/sources\/[^/]+\/mangas\/search/, (r) => { demandes++; return r.fulfill({ json: { results: ['Zinc', 'Baleine', 'Corail', 'Dune', 'Écume', 'Aube'].map((title, i) => ({ id: 'o' + i, title, author: 'Mori Aki', year: i ? 2010 + i : null })) } }); });
    await page.goto('/auteur.html?nom=Mori%20Aki');
    const titres = page.locator('.au-carte .se-title');
    await expect(titres).toHaveText(['Aube', 'Écume', 'Dune', 'Corail', 'Baleine', 'Zinc']);
    // Sans année, « Zinc » reste au bout dans les deux sens.
    await page.getByLabel('Trier les œuvres').selectOption('anciennes');
    await expect(titres).toHaveText(['Baleine', 'Corail', 'Dune', 'Écume', 'Aube', 'Zinc']);
    await page.getByLabel('Trier les œuvres').selectOption('titre');
    await expect(titres).toHaveText(['Aube', 'Baleine', 'Corail', 'Dune', 'Écume', 'Zinc']);
    await page.getByRole('button', { name: 'À découvrir 5' }).click();
    await expect(titres).toHaveCount(5);
    await expect(page.getByRole('button', { name: 'À découvrir 5' })).toBeFocused();
    await page.getByRole('button', { name: 'Chez toi 1' }).click();
    await expect(titres).toHaveText(['Baleine']);
    expect(demandes).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const { nombre, rapport } = await bloquantes(page);
    expect(nombre, rapport).toBe(0);
});

test('UXD-111 : rien trouvé, on propose d’autres écritures du nom', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [src('alpha', 'Alpha')] }));
    await page.route(/\/api\/sources\/[^/]+\/mangas\/search/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
    await page.goto('/auteur.html?nom=Mori%20Aki');
    await expect(page.locator('.au-essais a')).toHaveText(['Aki Mori', 'Mori', 'Aki']);
    await expect(page.locator('.au-essais a').first()).toHaveAttribute('href', 'auteur.html?nom=Aki%20Mori');
    await expect(page.locator('#auOutils')).toBeHidden();
});
