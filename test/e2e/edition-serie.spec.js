// FIC-11 : « Titres, auteurs et édition », replié, demandé seulement à l'ouverture. Tout est simulé.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('les noms sont réunis, cliquables, et demandés à l’ouverture', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/sources\/[^/]+\/mangas\/edi-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'edi-e2e', title: 'Alpha', titleAlt: 'アルファ', author: 'Eiichiro Oda', description: '', genres: [], cover: '' } }));
    await page.route(/\/mangas\/edi-e2e\/chapters/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
    await page.route(/\/anilist\//, (r) => r.fulfill({ json: { items: [], data: { Page: { media: [] }, Media: null } } }));
    const demandes = [];
    let panne = true;
    await page.route(/\/fiche\/edition/, (r) => {
        demandes.push(r.request().url());
        if (panne) return r.fulfill({ status: 502, json: { error: 'x' } });
        return r.fulfill({ json: { fiche: { titres: ['Alpha', 'アルファ', 'Alpha <i>'], auteurs: ['ODA Eiichiro'], dessinateurs: ['Boichi'], editeurs: ['Shueisha'], editeursTraduits: [], magazines: ['Jump'], site: 'https://www.mangaupdates.com/series/a' } } });
    });
    await page.goto('/serie.html?id=edi-e2e&source=mangadex');
    const bloc = page.locator('#editionBlock'), titre = bloc.locator('summary');
    await expect(titre).toBeVisible();
    await page.waitForTimeout(500);
    expect(demandes).toEqual([]);

    await titre.click();
    await expect(bloc).toContainText('ne peuvent pas être récupérés');
    await expect(bloc.getByRole('link', { name: 'Eiichiro Oda' })).toBeVisible();   // la source suffit
    panne = false;
    await titre.click();
    await titre.click();
    await expect(bloc).toContainText('Shueisha');
    await expect(bloc.locator('dt')).toHaveText(['Autres titres', 'Auteur', 'Dessin', 'Magazine', 'Éditeur d’origine']);
    await expect(bloc.locator('dd').nth(0).getByRole('link')).toHaveText(['アルファ', 'Alpha <i>']);
    await expect(bloc.locator('dd').nth(1).getByRole('link')).toHaveText(['Eiichiro Oda']);
    await expect(bloc.getByRole('link', { name: 'Boichi' })).toHaveAttribute('href', 'auteur.html?nom=Boichi');
    if (process.env.INKO_CAPTURE) { await bloc.scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.INKO_CAPTURE }); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
