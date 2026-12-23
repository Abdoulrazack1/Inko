// CPT-08 : « Qui lit ? » à l'ouverture, quand plusieurs profils sont ouverts sur l'appareil.
// Le serveur d'essai est en mode local (un seul compte) : le choix réel entre
// comptes est éprouvé par server/test/profils.db.test.js et
// test/unit/interface/comportement-profils.test.js.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });

test('la question est posée une fois par ouverture, puis l’ordinateur en mode local le dit', async ({ page, context }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#compte');
    await expect(page.locator('#cardProfils')).toBeHidden();   // mode local : un seul compte
    // Un appareil qui a connu deux profils, dans une nouvelle session.
    await page.evaluate(() => { localStorage.setItem('inko_profils', JSON.stringify({ n: 2 })); sessionStorage.clear(); });
    await page.goto('/bibliotheque.html');
    await expect(page).toHaveURL(/\/profils\.html\?retour=bibliotheque\.html$/);
    await expect(page.getByRole('heading', { name: 'Qui lit ?' })).toBeVisible();
    await expect(page.locator('#pfLocal')).toBeVisible();
    await expect(page.locator('#pfAjouter')).toBeHidden();
    // Le profil ouvert ramène là où on allait, et la question n'est plus posée.
    await page.locator('.pf-profil[aria-current="true"]').click();
    await expect(page).toHaveURL(/\/bibliotheque\.html$/);
    await page.goto('/accueil.html');
    await expect(page).toHaveURL(/\/accueil\.html$/);
    // Le serveur a dit « mode local » : une autre ouverture ne demande plus.
    const autre = await context.newPage();
    await autre.goto('/accueil.html');
    await expect(autre).toHaveURL(/\/accueil\.html$/);
    expect(await autre.evaluate(() => JSON.parse(localStorage.getItem('inko_profils')))).toMatchObject({ n: 1, local: true });
});

// UXD-99 : une carte par personne. La liste est simulée : le serveur d'essai
// n'a qu'un compte.
const QUATRE = [
    { id: 1, username: 'Alex', avatar: 'A', actuel: true },
    { id: 2, username: 'Lina', avatar: '🐱', actuel: false, enfant: true },
    { id: 3, username: 'Bibliothécaire en chef', avatar: 'BC', actuel: false },
    { id: 4, username: 'Sam', avatar: 'S', photo: '/users/4/photo?v=1', actuel: false },
];
for (const [largeur, rangees] of [[1280, 1], [390, 3]]) {
    test(`les cartes et « Ajouter » se rangent sans trou ni débordement (${largeur} px)`, async ({ page }) => {
        await page.setViewportSize({ width: largeur, height: 844 });
        await passerPremierLancement(page, { consentement: true });
        await page.route('**/api/auth/profils', (r) => r.fulfill({ json: { localMode: false, profils: QUATRE } }));
        await page.route('**/api/users/4/photo**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8H0z"/></svg>' }));
        await page.goto('/profils.html');
        await expect(page.locator('.pf-profil')).toHaveCount(4);
        await expect(page.locator('.pf-avatar img')).toBeVisible();
        const boites = await page.locator('.pf-profil, .pf-ajouter').evaluateAll((l) => l.map((e) => { const r = e.getBoundingClientRect(); return { y: Math.round(r.top), x: r.left, bord: r.right }; }));
        expect(new Set(boites.map((b) => b.y)).size).toBe(rangees);
        for (const b of boites) { expect(b.x).toBeGreaterThanOrEqual(0); expect(b.bord).toBeLessThanOrEqual(largeur); }
        // Deux personnes, deux couleurs.
        const fonds = await page.locator('.pf-profil').evaluateAll((l) => l.map((e) => getComputedStyle(e).backgroundColor));
        expect(new Set(fonds).size).toBe(4);
        const axe = await bloquantes(page);
        expect(axe.nombre, axe.rapport).toBe(0);
        await page.locator('#pfGerer').click();
        await expect(page.locator('.pf-oublier')).toHaveCount(4);
        await expect(page.locator('.pf-profil').first()).toBeDisabled();
    });
}
