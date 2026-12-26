// DEC-11 : « Par l'histoire » sur la page Recherche, et le relevé dans les réglages.
// Le hub est simulé ; le relevé et la comparaison sont dans server/test/recherche-sens.test.js.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });
const oeuvre = (id, title, tags = ['Cooking']) => ({ source: 'mangadex', sourceName: 'MangaDex', items: [{ id, title, cover: '', tags, status: 'ongoing', year: 2020 }] });

async function ouvrir(page, etat, adresse = '/recherche.html') {
    const vus = { phrases: [], titres: [] };
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/recherche-sens$/, (r) => {
        if (r.request().method() === 'GET') return r.fulfill({ json: { moteur: true, oeuvres: 3120, date: '2026-12-24T10:00:00Z', ailleurs: null, enCours: null, echec: null, ...etat } });
        vus.phrases.push(r.request().postDataJSON().q);
        return r.fulfill({ json: { groups: [oeuvre('z', 'Zeste de dragon'), oeuvre('a', 'Auberge des elfes')] } });
    });
    await page.route(/\/api\/.*mangas\/search/, (r) => { vus.titres.push(r.request().url()); return r.fulfill({ json: { results: [] } }); });
    await page.goto(adresse, { waitUntil: 'domcontentloaded' });
    return vus;
}

test('raconter une histoire rend les œuvres les plus proches, dans l’ordre', async ({ page }) => {
    const vus = await ouvrir(page);
    await page.getByRole('button', { name: 'Par l’histoire' }).click();
    const champ = page.getByRole('textbox', { name: /Rechercher un titre/ });
    await expect(champ).toBeFocused();
    await expect(champ).toHaveAttribute('placeholder', 'Raconte l’histoire que tu cherches');
    await champ.fill('Une histoire de cuisine dans un monde de fantasy');
    await expect(page.locator('.se-title')).toHaveText(['Zeste de dragon', 'Auberge des elfes']);
    expect(vus).toEqual({ phrases: ['Une histoire de cuisine dans un monde de fantasy'], titres: [] });
    await expect(page).toHaveURL(/sens=1/);
    expect((await bloquantes(page)).rapport).toBe('');
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + '-sens.png' });
    // L'adresse suffit à la retrouver ; « Par titre » redonne la recherche habituelle.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.se-title')).toHaveCount(2);
    await page.getByRole('button', { name: 'Par titre' }).click();
    await expect.poll(() => vus.titres.length).toBeGreaterThan(0);
    await expect(page).not.toHaveURL(/sens=1/);
});

test('sans relevé, rien n’est proposé ; ailleurs, on demande d’abord', async ({ page }) => {
    const vus = await ouvrir(page, { oeuvres: 0 }, '/recherche.html?q=dragon&sens=1');
    await expect.poll(() => vus.titres.length).toBeGreaterThan(0);
    await expect(page.getByRole('button', { name: 'Par l’histoire' })).toHaveCount(0);
    await page.unroute(/\/api\/recherche-sens$/);
    const la = await ouvrir(page, { ailleurs: 'sens.exemple.org' });
    await page.getByRole('button', { name: 'Par l’histoire' }).click();
    const dialogue = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await expect(dialogue).toContainText('sens.exemple.org');
    await dialogue.getByRole('button', { name: 'Annuler' }).click();
    await expect(page.getByRole('button', { name: 'Par titre' })).toHaveAttribute('aria-pressed', 'true');
    expect(la.phrases).toEqual([]);
});

test('l’administrateur lance le relevé, le suit et l’arrête', async ({ page }) => {
    let etat = { moteur: true, oeuvres: 0, date: null, ailleurs: null, enCours: null, echec: null };
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/instance\/moteurs$/, (r) => r.fulfill({ json: { moteurs: { sens: { url: 'http://192.168.1.20:11434', cle: false, modele: 'bge-m3:latest' } } } }));
    await page.route(/\/api\/recherche-sens$/, (r) => r.fulfill({ json: etat }));
    await page.route(/\/api\/instance\/recherche-sens$/, (r) => {
        etat = r.request().postDataJSON().arreter ? { ...etat, enCours: null, oeuvres: 320, date: '2026-12-24T10:00:00Z' } : { ...etat, enCours: { fait: 320, source: 'MangaDex' } };
        return r.fulfill({ json: { ok: true } });
    });
    await page.goto('/parametres.html#cardMoteurs', { waitUntil: 'domcontentloaded' });
    const carte = page.locator('#cardMoteurs');
    await carte.getByRole('button', { name: 'Relever' }).click();
    await expect(carte).toContainText('320 œuvres relevées, MangaDex');
    if (process.env.INKO_CAPTURE) await carte.screenshot({ path: process.env.INKO_CAPTURE + '-carte.png' });
    await carte.getByRole('button', { name: 'Arrêter' }).click();
    await expect(carte.getByRole('button', { name: 'Mettre à jour' })).toBeVisible();
    await expect(carte).toContainText('320 œuvres connues');
});
