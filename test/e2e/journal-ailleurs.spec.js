// STA-07 : relier le journal à un dossier du hub ou à Readwise, et arriver sur une note par son adresse.
// Le hub est simulé : rien n'est écrit sur le disque, rien ne part vers Readwise.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const NOTES = Array.from({ length: 24 }, (_, i) => ({ id: 100 + i, mangaId: 'ref-0', source: 'weebcentral', mangaTitle: 'Le Passeur de lune', chapterNum: 24 - i, body: `Note ${i}`, kind: 'note', createdAt: new Date(Date.UTC(2026, 10, 30 - i, 9)).toISOString() }));

async function ouvrir(page, etat, ancre = '') {
    const demandes = [];
    await figer(page, 'light');
    await page.route(/\/me\/notes\/stats/, (r) => r.fulfill({ json: { total: NOTES.length, series: 1, moods: {} } }));
    await page.route(/\/me\/notes(\?|$)/, (r) => r.fulfill({ json: { notes: NOTES, total: NOTES.length } }));
    await page.route(/\/me\/journal\/activite/, (r) => r.fulfill({ json: { jours: [] } }));
    await page.route(/\/me\/journal\/ailleurs/, (r) => {
        const m = r.request().method(), type = /ailleurs\/(\w+)/.exec(r.request().url())?.[1];
        if (m !== 'GET') demandes.push([m, type, r.request().postDataJSON()]);
        if (m === 'PUT' && type === 'readwise' && r.request().postDataJSON().jeton === 'mauvais') return r.fulfill({ status: 400, json: { error: 'Readwise ne reconnaît pas ce jeton.' } });
        if (m === 'PUT') etat[type] = { chemin: type === 'dossier' ? '/coffre/Inko' : undefined, erreur: null, envoyeLe: new Date().toISOString(), notes: 24 };
        if (m === 'DELETE') etat[type] = null;
        return r.fulfill({ json: etat });
    });
    await page.goto('/notes.html' + ancre);
    await expect(page.locator('.jr-note').first()).toBeVisible();
    return demandes;
}
async function feuille(page) {
    await page.getByRole('button', { name: 'Plus d’actions' }).click();
    await page.getByRole('menuitem', { name: 'Envoyer vers Obsidian ou Readwise' }).click();
    const f = page.getByRole('dialog', { name: 'Ton journal ailleurs' });
    await expect(f).toBeVisible();
    return f;
}

test('relier un dossier, le renvoyer, l’arrêter', async ({ page }) => {
    const demandes = await ouvrir(page, { dossier: null, readwise: null, possible: true });
    const f = await feuille(page), bloc = f.locator('[data-type="dossier"]');
    await bloc.getByRole('button', { name: 'Relier' }).click();
    await expect(bloc.getByRole('alert')).toHaveText('Indique le dossier.');
    await bloc.getByLabel('Dossier sur l’ordinateur qui héberge Inko').fill('/coffre');
    await page.keyboard.press('Enter');
    await expect(bloc.locator('.ja-chemin')).toHaveText('/coffre/Inko');
    await expect(bloc.locator('.ja-etat')).toContainText('24 notes');
    const { nombre, rapport } = await bloquantes(page);
    expect(nombre, rapport).toBe(0);
    await bloc.getByRole('button', { name: 'Envoyer maintenant' }).click();
    await expect(page.getByText('Ton journal est à jour')).toBeVisible();
    await bloc.getByRole('button', { name: 'Arrêter' }).click();
    await expect(bloc.getByRole('button', { name: 'Relier' })).toBeVisible();
    expect(demandes.map(([m, t]) => `${m} ${t}`)).toEqual(['PUT dossier', 'POST dossier', 'DELETE dossier']);
    expect(demandes[0][2]).toEqual({ chemin: '/coffre' });
});

test('au téléphone : Readwise dit pourquoi il refuse, et le dossier renvoie à l’ordinateur', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const demandes = await ouvrir(page, { dossier: null, readwise: null, possible: false });
    const f = await feuille(page), bloc = f.locator('[data-type="readwise"]');
    await expect(f.locator('[data-type="dossier"]')).toContainText('À relier sur l’ordinateur qui héberge Inko');
    await expect(f.locator('[data-type="dossier"] input')).toHaveCount(0);
    await bloc.getByLabel('Jeton Readwise').fill('mauvais');
    await bloc.getByRole('button', { name: 'Relier' }).click();
    await expect(bloc.getByRole('alert')).toHaveText('Readwise ne reconnaît pas ce jeton.');
    await bloc.getByLabel('Jeton Readwise').fill('bonjeton');
    await bloc.getByRole('button', { name: 'Relier' }).click();
    await expect(bloc.locator('.ja-etat')).toContainText('24 notes');
    expect(demandes[1][2].adresse).toMatch(/^http/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('une adresse de note mène à la note', async ({ page }) => {
    await ouvrir(page, { dossier: null, readwise: null, possible: true }, '#note-118');
    const note = page.locator('.jr-note[data-id="118"]');
    await expect(note).toBeInViewport();
    await expect(note).toBeFocused();
});
