'use strict';
// SOC-09 : lire à plusieurs. Le serveur est éprouvé avec de vrais comptes dans
// server/test/clubs.db.test.js ; ici, l'écran, face à un hub simulé.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { fauxClubs, exemples } = require('../helpers/faux-clubs');
const { bloquantes } = require('../helpers/axe');

test.use({ serviceWorkers: 'block' });
const PC = { width: 1280, height: 900 }, TELEPHONE = { width: 390, height: 844 };
const sansDebord = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

/** Ouvre une page face au faux hub ; rend ce qu'elle envoie. */
async function ouvrir(page, chemin, { taille = PC, etat, theme = 'light' } = {}) {
    await page.setViewportSize(taille);
    await figer(page, theme);
    const envois = await fauxClubs(page, etat);
    await page.goto(chemin);
    return envois;
}

for (const [nom, taille] of [['bureau', PC], ['téléphone', TELEPHONE]]) test(`mes clubs : l’invitation d’abord, puis où j’en suis (${nom})`, async ({ page }) => {
    await ouvrir(page, '/clubs.html', { taille });
    const invitation = page.getByRole('list', { name: 'Invitations' }).getByRole('listitem');
    await expect(invitation).toContainText(/Lou\s+t’invite à lire/);
    await expect(invitation).toContainText('Atelier Yoru');
    const cartes = page.getByRole('list', { name: 'Mes clubs' }).getByRole('listitem');
    await expect(cartes).toHaveCount(2);
    await expect(cartes.first()).toContainText('Étape 3 sur 4');
    await expect(cartes.first()).toContainText('À finir pour samedi');
    await expect(cartes.nth(1)).toContainText('C’était pour le 20 novembre');
    const { nombre, rapport } = await bloquantes(page);
    expect(nombre, rapport).toBe(0);
    expect(await sansDebord(page)).toBe(true);
});

test('rejoindre dit d’abord ce que les autres verront', async ({ page }) => {
    const envois = await ouvrir(page, '/clubs.html?id=3');
    await expect(page.locator('.cl-tete')).toContainText('chacun voit où en sont les autres dans cette série');
    await expect(page.locator('.cl-gens')).not.toContainText('Chapitre');
    await expect(page.locator('[data-etape]')).toHaveCount(0);
    expect(envois).toEqual([]);
    await page.getByRole('button', { name: 'Rejoindre' }).click();
    await expect(page.getByRole('heading', { name: 'Où en est chacun' })).toBeVisible();
    expect(envois).toEqual([['POST', '/3/reponse', { accepte: true }]]);
});

for (const [nom, taille] of [['bureau', PC], ['téléphone', TELEPHONE]]) test(`une étape pas finie garde sa discussion fermée (${nom})`, async ({ page }) => {
    const envois = await ouvrir(page, '/clubs.html?id=1', { taille });
    const etape = page.getByRole('button', { name: /L’île sans nom/ });
    await expect(etape).toHaveAttribute('aria-expanded', 'false');
    await etape.click();
    await expect(etape).toHaveAttribute('aria-expanded', 'true');
    await expect(etape).toBeFocused();
    await expect(page.locator('.cl-close')).toContainText('3 messages t’attendent');
    await expect(page.locator('body')).not.toContainText('Vous n’êtes pas prêts');
    const { nombre, rapport } = await bloquantes(page);
    expect(nombre, rapport).toBe(0);
    await page.getByRole('button', { name: 'Lire quand même' }).click();
    await expect(page.locator('.cl-fil')).toContainText('Vous n’êtes pas prêts');
    expect(envois).toEqual([]);
    expect(await sansDebord(page)).toBe(true);
});

test('la notification ouvre la bonne étape, et l’on y écrit', async ({ page }) => {
    const envois = await ouvrir(page, '/clubs.html?id=1&etape=6');
    await expect(page.locator('.cl-fil li')).toHaveCount(2);
    const champ = page.getByLabel('Ton message sur cette étape');
    await champ.fill('Je n’avais <b>rien</b> vu.');
    // Regarder une autre étape ne perd pas ce qu'on écrivait.
    await page.getByRole('button', { name: /Chapitres 7 à 12/ }).click();
    await expect(page.locator('.cl-rien')).toBeVisible();
    await page.getByRole('button', { name: /La traversée/ }).click();
    await expect(champ).toHaveValue('Je n’avais <b>rien</b> vu.');
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.locator('.cl-fil li')).toHaveCount(3);
    await expect(page.locator('.cl-fil li').last()).toContainText('Je n’avais <b>rien</b> vu.');
    await expect(champ).toHaveValue('');
    await expect(champ).toBeFocused();
    expect(envois).toEqual([['POST', '/1/etapes/6/messages', { texte: 'Je n’avais <b>rien</b> vu.' }]]);
});

test('dire où l’on en est sur papier fait avancer d’une étape', async ({ page }) => {
    const envois = await ouvrir(page, '/clubs.html?id=1');
    await page.getByRole('button', { name: 'Plus d’actions' }).click();
    await page.getByRole('menuitem', { name: 'Dire où j’en suis' }).click();
    const boite = page.getByRole('dialog');
    await boite.getByRole('textbox').fill('18');
    await boite.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('.cl-tete')).toContainText('Étape 4 sur 4');
    await expect(page.locator('.cl-fil')).toContainText('Vous n’êtes pas prêts');
    expect(envois).toEqual([['PUT', '/1/position', { chapitre: 18 }]]);
});

test('continuer la lecture ouvre le chapitre qui suit le mien', async ({ page }) => {
    const etat = exemples();
    etat.clubs[1].membres[0].chapitre = 8;
    await ouvrir(page, '/clubs.html?id=1', { etat });
    await page.getByRole('button', { name: 'Continuer la lecture' }).click();
    await page.waitForURL(/chapitre\.html.*chapter=c9/);
});

test('changer les étapes : un nom d’arc, une étape de plus, un invité de moins', async ({ page }) => {
    const envois = await ouvrir(page, '/clubs.html?id=1');
    await page.getByRole('button', { name: 'Plus d’actions' }).click();
    await page.getByRole('menuitem', { name: 'Modifier le club' }).click();
    const feuille = page.getByRole('dialog', { name: 'Modifier le club' });
    await expect(feuille.locator('[data-rang]')).toHaveCount(4);
    await feuille.locator('[data-rang="1"] [data-c="nom"]').fill('Le port');
    await feuille.getByRole('button', { name: 'Ajouter une étape' }).click();
    await expect(feuille.locator('[data-rang="4"] [data-c="au"]')).toHaveValue('30');
    await feuille.getByLabel('Sacha').uncheck();
    const { nombre, rapport } = await bloquantes(page);
    expect(nombre, rapport).toBe(0);
    await feuille.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('.cl-chemin')).toContainText('Le port');
    const [[methode, chemin, corps]] = envois;
    expect([methode, chemin, corps.membres]).toEqual(['PUT', '/1', [21, 22]]);
    expect(corps.etapes.map((e) => [e.du, e.au])).toEqual([[1, 6], [7, 12], [13, 18], [19, 24], [25, 30]]);
});

for (const [nom, taille] of [['bureau', PC], ['téléphone', TELEPHONE]]) test(`créer depuis la fiche : le découpage se voit avant d’inviter (${nom})`, async ({ page }) => {
    const envois = await ouvrir(page, '/serie.html?id=ref-1&source=weebcentral', { taille, etat: { clubs: [], mots: {} } });
    await page.locator('#btnMore').click();
    await page.getByRole('menuitem', { name: 'Lire à plusieurs' }).click();
    const feuille = page.getByRole('dialog', { name: /Lire « .+ » à plusieurs/ });
    await feuille.getByLabel('Du chapitre').fill('1');
    await feuille.getByLabel('Une étape, c’est').selectOption('5');
    await expect(feuille.getByRole('status')).toContainText(/3\s*étapes, une discussion pour chacune\..*La dernière est à finir pour le 22 décembre 2026/s);
    await feuille.getByRole('button', { name: 'Inviter' }).click();
    await expect(page.locator('#mh-toasts')).toContainText('Choisis au moins une personne');
    expect(envois).toEqual([]);
    await feuille.getByLabel('Alex').check();
    const { nombre, rapport } = await bloquantes(page);
    expect(nombre, rapport).toBe(0);
    await feuille.getByRole('button', { name: 'Inviter' }).click();
    await page.waitForURL(/clubs\.html\?id=9/);
    const [[, , corps]] = envois;
    expect(corps.membres).toEqual([21]);
    expect(corps.etapes).toEqual([{ nom: null, du: 1, au: 5, pour: '2026-12-08' }, { nom: null, du: 6, au: 10, pour: '2026-12-15' }, { nom: null, du: 11, au: 12, pour: '2026-12-22' }]);
});

test('l’accueil montre mes clubs, une invitation devant', async ({ page }) => {
    await ouvrir(page, '/accueil.html');
    const lignes = page.locator('#shelfClubs li');
    await expect(lignes).toHaveCount(3);
    await expect(lignes.first()).toContainText('Lou t’invite à lire à plusieurs');
    await expect(lignes.nth(1)).toContainText('Un membre est devant toi');
});

test('sans club, rien sur l’accueil et aucune demande de plus', async ({ page }) => {
    let demandes = 0, activite = 0;
    page.on('request', (r) => { if (/\/api\/me\/clubs/.test(r.url())) demandes++; });
    page.on('requestfinished', (r) => { if (/foyer\/activite/.test(r.url())) activite++; });
    await ouvrir(page, '/accueil.html', { etat: { clubs: [], mots: {} } });
    await expect.poll(() => activite).toBeGreaterThan(0);
    await expect(page.locator('#shelfClubs')).toBeHidden();
    expect(demandes).toBe(0);
    await page.goto('/clubs.html');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('au même rythme');
});
