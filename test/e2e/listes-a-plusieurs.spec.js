'use strict';
// SOC-05 : une liste à plusieurs mains. Le serveur est éprouvé avec de vrais
// comptes dans server/test/listes-partagees.db.test.js ; ici, l'écran, avec des
// comptes simulés (la suite n'en a qu'un).
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');

test.use({ serviceWorkers: 'block' });
const serie = (n, par) => ({ mangaId: 'm' + n, title: 'Série ' + n, source: 'mangadex', addedAt: '2026-11-01T10:00:00Z', par });
const base = { description: '', isPublic: false, smart: false, rules: null, createdAt: '2026-10-02T10:00:00Z' };
const liste = (o) => { const l = { ...base, ...o }; return { ...l, mangaIds: l.items.map((i) => i.mangaId) }; };

/** Ouvre `page` avec ces listes ; rend ce que l'écran a envoyé. */
async function avec(page, listes, chemin) {
    await passerPremierLancement(page, { consentement: true });
    const envois = [];
    await page.route(/\/api\/me\/lists(\?.*)?$/, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: listes }) : r.continue()));
    await page.route(/\/api\/me\/foyer$/, (r) => r.fulfill({ json: { membres: [{ id: 21, nom: 'Alex' }, { id: 22, nom: 'Lou' }] } }));
    await page.route(/\/api\/me\/lists\/\d+\/membres(\/moi)?$/, (r) => {
        const q = r.request();
        envois.push([q.method(), new URL(q.url()).pathname, q.postDataJSON()]);
        const noms = { 21: 'Alex', 22: 'Lou' };
        return r.fulfill({ json: { ok: true, membres: (q.postDataJSON()?.membres || []).map((m) => ({ ...m, nom: noms[m.id] })) } });
    });
    await page.goto(chemin);
    return envois;
}

for (const [nom, largeur, hauteur] of [['bureau', 1280, 800], ['téléphone', 390, 844]]) test(`inviter dans sa liste : ${nom}`, async ({ page }) => {
    await page.setViewportSize({ width: largeur, height: hauteur });
    const envois = await avec(page, [liste({ id: 7, name: 'À deux', role: 'proprietaire', membres: [], items: [serie(1)] })], '/collection-detail.html?id=7');
    await expect(page.locator('.cd-gens')).toHaveCount(0);
    await page.locator('#cdPlus').click();
    await page.getByRole('menuitem', { name: 'Inviter quelqu’un' }).click();
    const feuille = page.getByRole('dialog', { name: 'Inviter dans la liste' });
    await expect(feuille.getByLabel('Alex')).toHaveValue('');
    await feuille.getByLabel('Alex').selectOption({ label: 'Peut modifier' });
    await feuille.getByLabel('Lou').selectOption({ label: 'Peut lire' });
    const { nombre, rapport } = await bloquantes(page);
    expect(nombre, rapport).toBe(0);
    await feuille.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('#cdGens')).toContainText('Alex et Lou');
    expect(envois).toEqual([['PUT', '/api/me/lists/7/membres', { membres: [{ id: 21, ecrire: true }, { id: 22, ecrire: false }] }]]);
    // Le nom rouvre la feuille, avec ce qui vient d'être choisi.
    await page.locator('#cdGens').click();
    await expect(feuille.getByLabel('Alex')).toHaveValue('ecrire');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

const DE_ALEX = { proprietaire: { id: 21, nom: 'Alex' }, membres: [{ id: 22, nom: 'Lou', ecrire: false }], items: [serie(1, 'Alex'), serie(2)] };

test('invité à modifier : on ajoute et on range, on ne règle rien', async ({ page }) => {
    await avec(page, [liste({ id: 8, name: 'Chez Alex', role: 'ecrire', ...DE_ALEX })], '/collection-detail.html?id=8');
    await expect(page.locator('.cd-faits')).toContainText('par Alex');
    await expect(page.locator('p.cd-gens')).toContainText('Alex et Lou');
    await expect(page.locator('#cdAjouter')).toBeVisible();
    await expect(page.locator('#cdOrganiser')).toBeVisible();
    await expect(page.locator('#cdContent')).toContainText('par Alex');
    await page.locator('#cdPlus').click();
    await expect(page.getByRole('menuitem')).toHaveText(['Copier dans mes listes', 'Quitter la liste']);
});

test('invité à lire : rien à modifier ; quitter demande d’abord', async ({ page }) => {
    const envois = await avec(page, [liste({ id: 9, name: 'À regarder', role: 'lire', ...DE_ALEX })], '/collection-detail.html?id=9');
    await expect(page.locator('.cd-faits')).toContainText('lecture seule');
    await expect(page.locator('#cdAjouter, #cdOrganiser')).toHaveCount(0);
    await page.goto('/collections.html');
    const carte = page.locator('.list-card').filter({ hasText: 'À regarder' });
    await expect(carte).toContainText('par Alex');
    await carte.getByRole('button').click();
    await expect(page.getByRole('menuitem')).toHaveText(['Dupliquer', 'Quitter la liste']);
    await page.getByRole('menuitem', { name: 'Quitter la liste' }).click();
    expect(envois).toEqual([]);
    await page.getByRole('button', { name: 'Quitter', exact: true }).click();
    await expect.poll(() => envois).toEqual([['DELETE', '/api/me/lists/9/membres/moi', null]]);
});

test('seul sur le hub : la feuille le dit', async ({ page }) => {
    await avec(page, [liste({ id: 7, name: 'À moi', role: 'proprietaire', membres: [], items: [] })], '/collections.html');
    await page.route(/\/api\/me\/foyer$/, (r) => r.fulfill({ json: { membres: [] } }));
    await page.locator('.list-card').getByRole('button').click();
    await page.getByRole('menuitem', { name: 'Inviter quelqu’un' }).click();
    await expect(page.getByRole('dialog', { name: 'Inviter dans la liste' })).toContainText('Tu es seul sur ce hub');
});
