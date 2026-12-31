'use strict';
// UXD-75 : la page d'une liste. On range à la poignée (au clavier ici, c'est la
// même route), on retire et on annule, on rend publique en partageant, et une
// liste intelligente se règle depuis sa page.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

test.use({ serviceWorkers: 'block' });
const tient = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const [nom, largeur, hauteur] of [['bureau', 1280, 800], ['téléphone', 390, 844]]) test(`organiser une liste : ${nom}`, async ({ page }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width: largeur, height: hauteur });
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/collections.html');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    const id = await page.evaluate(async () => {
        const l = await API.me.createList({ name: 'À organiser' });
        for (const t of ['Un', 'Deux', 'Trois']) await API.me.addToList(l.id, 'org-' + t, { source: 'mangadex', title: t });
        return l.id;
    });
    try {
        await page.goto('/collection-detail.html?id=' + id);
        const titres = page.locator('.cd-serie-card-title'), rangees = page.locator('.df-rangee .df-titre');
        await expect(titres).toHaveText(['Un', 'Deux', 'Trois']);
        await page.locator('#cdOrganiser').click();
        await expect(rangees).toHaveText(['Un', 'Deux', 'Trois']);
        // La poignée garde le focus pendant qu'on monte.
        await page.getByRole('button', { name: 'Déplacer « Trois »' }).focus();
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('ArrowUp');
        await expect(rangees).toHaveText(['Trois', 'Un', 'Deux']);
        // Retirer, puis annuler : elle revient à sa place.
        await page.getByRole('button', { name: 'Retirer « Un »' }).click();
        await expect(rangees).toHaveText(['Trois', 'Deux']);
        await page.getByRole('button', { name: 'Annuler' }).click();
        await expect(rangees).toHaveText(['Trois', 'Un', 'Deux']);
        expect(await tient(page)).toBe(true);
        await page.locator('#cdFini').click();
        await expect(titres).toHaveText(['Trois', 'Un', 'Deux']);
        await page.reload();
        await expect(titres).toHaveText(['Trois', 'Un', 'Deux']);
        expect(await tient(page)).toBe(true);
    } finally { await page.evaluate((x) => API.me.deleteList(x), id); }
});

test('partager une liste privée propose de la rendre publique ; son ⋯ la referme', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/collections.html');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    const id = await page.evaluate(async () => (await API.me.createList({ name: 'Encore privée' })).id);
    // Un profil privé demande une seconde confirmation : ce n'est pas l'objet ici.
    await page.route('**/api/me/settings', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { privacy: { privateProfile: false } } }) : r.continue()));
    try {
        await page.goto('/collection-detail.html?id=' + id);
        const faits = page.locator('.cd-faits');
        await expect(faits).toContainText('Privée');
        await page.locator('#cdPlus').click();
        await expect(page.getByRole('menuitem', { name: 'Rendre privée' })).toHaveCount(0);
        await page.getByRole('menuitem', { name: 'Partager' }).click();
        await page.getByRole('button', { name: 'Rendre publique' }).click();
        await expect(page.locator('#pqrLien')).toHaveValue(new RegExp(`/liste\\.html\\?id=${id}$`));
        await expect(faits).toContainText('Publique');
        await page.getByRole('button', { name: 'Fermer' }).click();
        await page.locator('#cdPlus').click();
        await page.getByRole('menuitem', { name: 'Rendre privée' }).click();
        await expect(faits).toContainText('Privée');
        expect(await page.evaluate(async (x) => (await API.me.lists()).find((l) => l.id === x).isPublic, id)).toBe(false);
    } finally { await page.evaluate((x) => API.me.deleteList(x), id); }
});

test('une liste intelligente se règle depuis sa page, et ne se range pas', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/collections.html');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    const id = await page.evaluate(async () => (await API.me.createList({ name: 'Toute seule', rules: { status: ['paused'], category: 'aucune-xyz' } })).id);
    try {
        await page.goto('/collection-detail.html?id=' + id);
        await expect(page.locator('.cd-faits')).toContainText('Intelligente');
        await expect(page.locator('#cdAjouter, #cdOrganiser')).toHaveCount(0);
        await expect(page.locator('#cdContent')).toContainText('ne suit ses critères');
        await page.locator('#cdPlus').click();
        await page.getByRole('menuitem', { name: 'Régler les critères' }).click();
        await expect(page.locator('#listName')).toHaveValue('Toute seule');
        await expect(page.locator('#listSmart')).toBeChecked();
        await expect(page.locator('#listRuleStatus input[value="paused"]')).toBeChecked();
    } finally { await page.evaluate((x) => API.me.deleteList(x), id); }
});

// UXD-102 : une liste se reconnaît à ses couvertures, dans la grille comme sur sa page.
test('ses couvertures en éventail, et le signe quand elle est vide', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/collections.html');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    const [pleine, vide] = await page.evaluate(async () => {
        const a = await API.me.createList({ name: 'En éventail' }), b = await API.me.createList({ name: 'Rien dedans' });
        for (const t of ['Un', 'Deux', 'Trois', 'Quatre']) await API.me.addToList(a.id, 'ev-' + t, { source: 'mangadex', title: t, cover: `https://exemple.test/${t}.png` });
        return [a.id, b.id];
    });
    try {
        await page.reload();
        const carte = (id) => page.locator(`.list-card[data-list-id="${id}"]`);
        await expect(carte(pleine).locator('.ev-carte')).toHaveCount(4);
        await expect(carte(vide)).toHaveAttribute('data-signe', '束');
        // Toute la carte ouvre la liste, pas seulement son nom.
        await carte(pleine).click({ position: { x: 60, y: 200 } });
        await expect(page.locator('.cd-title')).toHaveText('En éventail');
        // Trois ou cinq, pour qu'il y en ait une droite au milieu.
        await expect(page.locator('.cd-affiche .ev-carte')).toHaveCount(3);
        await page.locator('.cd-affiche .ev-carte').first().evaluate((x) => { x.dataset.temoin = '1'; });
        await page.locator('#cdOrganiser').click();
        await expect(page.locator('.cd-affiche .ev-carte[data-temoin]')).toHaveCount(1);
    } finally { await page.evaluate((l) => Promise.all(l.map((x) => API.me.deleteList(x))), [pleine, vide]); }
});

test('rendre une liste publique avec un profil privé : c’est dit avant et après', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/collections.html');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    const prive = (v) => page.evaluate((v) => API.me.settings().then((s) => API.me.saveSettings({ ...s, privacy: { ...s.privacy, privateProfile: v } })), v);
    await prive(true);
    try {
        await page.reload();
        await page.getByRole('button', { name: /Nouvelle liste|Créer une liste/ }).first().click();
        await page.locator('#listName').fill('Avis privé');
        await expect(page.locator('#listPriveAvis')).toBeHidden();
        await page.getByText('Liste publique').click();
        await expect(page.locator('#listPriveAvis')).toContainText('Ton profil est privé');
        await page.locator('#listSave').click();
        await expect(page.getByText('mais ton profil est privé')).toBeVisible();
        await page.getByRole('button', { name: 'Régler mon profil' }).click();
        await expect(page.locator('#tab-confidentialite')).toBeVisible();
        await prive(false);
        await page.goto('/collections.html');
        await page.getByRole('button', { name: /Nouvelle liste|Créer une liste/ }).first().click();
        await page.getByText('Liste publique').click();
        await page.waitForTimeout(300);
        await expect(page.locator('#listPriveAvis')).toBeHidden();
    } finally {
        await prive(true);
        await page.evaluate(async () => { for (const l of await API.me.lists()) if (l.name === 'Avis privé') await API.me.deleteList(l.id); });
    }
});
