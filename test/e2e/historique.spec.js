// STA-04 (historique complet) et PAGE-02 (classer une reprise comme terminée).
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('historique : remonter, chercher, retirer, relire', async ({ page }) => {
    test.setTimeout(60000);
    await passerPremierLancement(page, { consentement: true });
    const JOUR = 86400000, t = Date.now();
    const l = (m, c, n, quand) => ({ mangaId: m, chapterId: c, chapitre: n, luLe: quand, titre: 'Série ' + m, cover: null, source: 'mangadex' });
    const demandes = [], retires = [];
    await page.route(/\/api\/me\/history(\?|$)/, (r) => {
        const u = new URL(r.request().url()).searchParams;
        demandes.push(u.toString());
        if (u.get('q') === 'rien') return r.fulfill({ json: { lectures: [], suite: null } });
        if (u.get('apres')) return r.fulfill({ json: { lectures: [l('C', 'c9', 9, t - 40 * JOUR)], suite: null } });
        return r.fulfill({ json: { lectures: [l('A', 'a1', 1, t), l('A', 'a2', 2, t), l('B', 'b1', 5, t - JOUR)], suite: { avant: 1000, apres: 'b1' } } });
    });
    await page.route(/\/api\/me\/history\/[^?]+/, (r) => { retires.push(r.request().method() + ' ' + r.request().url().split('/history/')[1]); return r.fulfill({ json: { ok: true } }); });
    await page.goto('/historique.html');
    await expect(page.locator('.hi-jour h2 small')).toHaveText(['Aujourd’hui', 'Hier']);
    // Deux chapitres d'affilée font une suite ; la toucher rouvre le dernier lu.
    const suite = page.getByRole('link', { name: 'Chap. 1 à 2' });
    await expect(suite).toHaveAttribute('href', /chapter=a2/);
    await expect(page.locator('.hi-jour').first()).toContainText('2 chapitres');
    await expect(page.getByRole('link', { name: 'Chap. 5' })).toHaveAttribute('href', /manga=B&chapter=b1&source=mangadex/);
    await page.getByRole('button', { name: 'Remonter plus loin' }).click();
    await expect(page.locator('.hi-jour')).toHaveCount(3);
    expect(demandes.at(-1)).toBe('avant=1000&apres=b1');
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await page.getByRole('button', { name: 'Actions : Série A' }).click();
    await page.getByRole('menuitem', { name: 'Voir les chapitres lus' }).click();
    await page.getByRole('button', { name: 'Retirer Chap. 1' }).click();
    await page.getByRole('button', { name: 'Retirer', exact: true }).click();
    await expect(suite).toHaveCount(0);
    await expect(page.locator('.mh-feuille')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Chap. 2', exact: true })).toBeVisible();
    expect(retires).toEqual(['DELETE A?chapterId=a1']);

    await page.locator('#hiDate').fill('2026-05-02');
    await expect.poll(() => demandes.at(-1)).toBe('avant=' + await page.evaluate(() => new Date(2026, 4, 3).getTime() / 1000));
    await expect(page.locator('.hi-date')).toContainText('2 mai 2026');
    await expect(page.locator('#hiResultat')).toContainText('Jusqu’au 2 mai 2026');
    await page.locator('#hiRecherche').fill('rien');
    await page.getByRole('button', { name: 'Tout afficher' }).click();
    await expect(page.locator('.hi-jour')).toHaveCount(2);
    expect(demandes.at(-1)).toBe('');
});

test('accueil : « Classer comme terminée » classe la série et la sort de Reprendre', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const faits = [];
    let present = true;
    await page.route(/\/api\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [{ mangaId: 'A', source: 'mangadex', title: 'Série A', cover: '/assets/img/icon.svg' }] }));
    await page.route(/\/api\/me\/progress(\?|$)/, (r) => r.fulfill({ json: present ? { A: { chapterId: 'a1', chapter: 1, page: 3, source: 'mangadex', updatedAt: new Date().toISOString() } } : {} }));
    await page.route(/\/api\/me\/(library|progress)\/A/, (r) => {
        faits.push(r.request().method() + ' ' + (r.request().postDataJSON()?.status || ''));
        if (r.request().method() === 'DELETE') present = false;
        return r.fulfill({ json: { ok: true } });
    });
    await page.goto('/accueil.html');
    await page.getByRole('button', { name: 'Autres actions pour « Série A »' }).click();
    await page.getByRole('menuitem', { name: 'Classer comme terminée' }).click();
    await expect(page.locator('.rep-une')).toHaveCount(0);
    expect(faits).toEqual(['PUT completed', 'DELETE ']);
});
