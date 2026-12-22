'use strict';
// UXD-76 : une seule feuille « Ajouter à une liste », d'une fiche comme d'une
// sélection. Les listes sont simulées : on observe ce que l'écran envoie.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');

test.use({ serviceWorkers: 'block' });

async function observer(page, listes) {
    const envois = [];
    await figer(page, 'light');
    await page.route(/\/api\/me\/lists(\?|$)/, (r) => {
        if (r.request().method() === 'GET') return r.fulfill({ json: listes });
        envois.push('créer ' + r.request().postDataJSON().name);
        return r.fulfill({ json: { id: 50, name: r.request().postDataJSON().name, smart: false, mangaIds: [] } });
    });
    await page.route(/\/api\/me\/lists\/\d+\/items/, (r) => {
        const q = r.request(), [, liste, serie] = /lists\/(\d+)\/items\/?([^?]*)/.exec(q.url());
        envois.push(q.method() === 'DELETE' ? `− ${liste} ${serie}` : `+ ${liste} ${q.postDataJSON().mangaId}`);
        return r.fulfill({ json: { ok: true } });
    });
    return envois;
}
const liste = (id, name, ids, p) => ({ id, name, smart: false, mangaIds: ids, items: ids.map((i) => ({ id: i, title: i, source: 'weebcentral' })), ...p });

for (const [nom, largeur, hauteur] of [['bureau', 1280, 800], ['téléphone', 390, 844]]) test(`une sélection de la bibliothèque : ${nom}`, async ({ page }) => {
    await page.setViewportSize({ width: largeur, height: hauteur });
    const cartes = page.locator('#libGrid [data-manga-id]');
    const envois = await observer(page, []);
    await page.goto('/bibliotheque.html');
    await expect(cartes.first()).toBeVisible();
    const [a, b] = await cartes.evaluateAll((l) => l.map((c) => c.dataset.mangaId));
    await page.route(/\/api\/me\/lists(\?|$)/, (r) => (r.request().method() === 'GET'
        ? r.fulfill({ json: [liste(1, 'En partie', [a]), liste(2, 'Automatique', [], { smart: true }), liste(3, 'De Sam', [], { role: 'lire' })] }) : r.fallback()));
    await page.evaluate((ids) => window.MHSelection.choisir(ids), [a, b]);
    await page.locator('#bulkActions [data-lot="liste"]').click();
    const feuille = page.getByRole('dialog', { name: 'Ajouter à une liste' }), rangee = feuille.locator('[data-liste="1"]');
    await expect(feuille.locator('[data-liste]')).toHaveCount(1);
    await expect(rangee).toHaveAttribute('aria-pressed', 'mixed');
    await expect(rangee).toContainText('1 sur 2 déjà dedans');
    const { nombre, rapport } = await bloquantes(page);
    expect(nombre, rapport).toBe(0);
    // En partie : on complète. Tout : on retire tout.
    await rangee.click();
    await expect(rangee).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => envois).toEqual([`+ 1 ${b}`]);
    await rangee.click();
    await expect(rangee).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => envois).toEqual([`+ 1 ${b}`, `− 1 ${a}`, `− 1 ${b}`]);
    // Une nouvelle liste reçoit aussitôt la sélection.
    await feuille.getByRole('button', { name: 'Nouvelle liste' }).click();
    await feuille.getByLabel('Nom de la nouvelle liste').fill('Pour Noël');
    await page.keyboard.press('Enter');
    await expect(feuille.locator('[data-liste="50"]')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => envois.slice(3)).toEqual(['créer Pour Noël', `+ 50 ${a}`, `+ 50 ${b}`]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('depuis la fiche : la même feuille, avec une recherche dès huit listes', async ({ page }) => {
    const envois = await observer(page, Array.from({ length: 9 }, (_, i) => liste(i + 1, i === 8 ? 'Été à relire' : 'Liste ' + (i + 1), [])));
    await page.goto('/serie.html?id=ref-0&source=weebcentral');
    await page.locator('#btnAddList').evaluate((b) => /** @type {HTMLElement} */ (b).click());
    const feuille = page.getByRole('dialog', { name: 'Ajouter à une liste' });
    await expect(feuille.locator('[data-liste]')).toHaveCount(9);
    await feuille.getByLabel('Chercher une liste').fill('ete');
    await expect(feuille.locator('[data-liste]')).toHaveCount(1);
    await feuille.locator('[data-liste="9"]').click();
    await expect.poll(() => envois.length).toBe(1);
    expect(envois[0]).toMatch(/^\+ 9 /);
});
