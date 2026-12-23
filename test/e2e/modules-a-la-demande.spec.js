// ARC-06 — trois commandes qui ne faisaient RIEN, sans erreur : le module
// qu'elles appelaient n'était pas chargé par la page, et `MH?.x` l'avalait.
// scripts/qualite/verifier-globales.js cherche ce défaut dans le code ; ici, on
// vérifie que les commandes répondent.
'use strict';
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => { await passerPremierLancement(page, { consentement: true }); });

test('la télécommande s’ouvre depuis une page sans feuille montante', async ({ page }) => {
    await page.goto('/profil.html');
    await page.waitForFunction(() => window.MH?.ouvrirTelecommande && window.API?.isLoggedIn?.());
    await page.evaluate(() => { window.MH.ouvrirTelecommande(); });
    await expect(page.locator('.mh-tc')).toBeVisible();
});

test('un fichier local affiche ses messages', async ({ page }) => {
    await page.goto('/localreader.html?id=absent&type=cbz');
    await expect(page.locator('.lr-panne')).toBeVisible();
    await page.evaluate(() => window.MH.toast('Rien à lire dans ce chapitre'));
    await expect(page.getByRole('alert')).toHaveText('Rien à lire dans ce chapitre');
});

test('le lecteur de fichiers ouvert sans fichier mène à « Mes fichiers »', async ({ page }) => {
    await page.goto('/localreader.html');
    await expect(page).toHaveURL(/\/import\.html$/);
});

test.describe('au doigt', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } });
    test('le réglage « Mode une main » est proposé, et il s’enregistre', async ({ page }) => {
        await page.goto('/parametres.html');
        const ligne = page.locator('#rowUneMain');
        await expect(ligne).not.toHaveAttribute('hidden', /.*/);
        await page.evaluate(() => document.getElementById('chkUneMain').click());
        expect(await page.evaluate(() => window.MH.uneMain.arme())).toBe(true);
        await page.evaluate(() => document.getElementById('chkUneMain').click());
        expect(await page.evaluate(() => window.MH.uneMain.arme())).toBe(false);
    });
});

// ARC-01 — sortis de global.js, chargés au premier usage.
test('recherche instantanée : suggestions au premier focus, flèches, Entrée', async ({ page }) => {
    const erreurs = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    await page.route(/\/api\/.*mangas\/(search|popular)\?/, (r) => r.fulfill({ json: { results: [{ id: 'a', title: 'Alpha & <b>' }, { id: 'b', title: 'Bêta' }] } }));
    await page.goto('/profil.html');
    const champ = page.locator('#headerSearch');
    await expect(champ).toHaveAttribute('role', 'combobox');
    await champ.focus();
    await page.keyboard.type('al');
    await expect(page.locator('#searchOpt0 .title')).toHaveText('Alpha & <b>');
    await expect(page.locator('#searchOptAll')).toHaveAttribute('href', /q=al$/);   // les résultats de « al » sont là
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#searchOpt1')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/serie\.html\?id=b/);
    expect(erreurs).toEqual([]);
});

test('recherche : sans le module, Entrée ouvre quand même la page de recherche', async ({ page }) => {
    await page.route('**/recherche-rapide.js', (r) => r.abort());
    await page.goto('/profil.html');
    await page.locator('#headerSearch').focus();
    await page.keyboard.type('monstre');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/recherche\.html\?q=monstre/);
});

test('menu « Reprendre » : s’ouvre au clic droit, se ferme avec Échap', async ({ page }) => {
    await page.route('**/api/me/progress', (r) => r.fulfill({ json: { m1: { chapterId: 'c1', chapter: '3', source: 'weebcentral', page: 2, updatedAt: '2026-12-12T10:00:00Z' } } }));
    await page.goto('/profil.html');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    await page.evaluate(() => { document.getElementById('btnContinue').style.display = ''; });
    await page.locator('#btnContinue').click({ button: 'right' });
    await expect(page.locator('#mhContinueMenu [role="menuitem"]')).toHaveCount(1, { timeout: 20000 });
    await page.keyboard.press('Escape');
    await expect(page.locator('#mhContinueMenu')).toHaveCount(0);
});

test('une fenêtre déjà utilisée garde le champ où l’on écrit', async ({ page }) => {
    await page.goto('/profil.html');
    const actifs = await page.evaluate(() => {
        const d = document.createElement('div');
        d.innerHTML = '<input id="premier"><input id="second">';
        document.body.appendChild(d);
        const piege = () => { const liberer = window.MH.piegerFocus(d); const id = document.activeElement.id; liberer(); return id; };
        const enEntrant = piege();
        d.querySelector('#second').focus();
        return [enEntrant, piege()];
    });
    expect(actifs).toEqual(['premier', 'second']);
});

test('recherche : la session qui s’ouvre pendant la frappe n’efface rien', async ({ page }) => {
    let ouvrirSession;
    const attente = new Promise((r) => { ouvrirSession = r; });
    await page.route(/\/auth\/local/, async (r) => { await attente; await r.continue(); });
    await page.route(/\/api\/.*mangas\/(search|popular)\?/, (r) => r.fulfill({ json: { results: [{ id: 'a', title: 'Alpha' }] } }));
    await page.goto('/profil.html');
    const champ = page.locator('#headerSearch');
    await expect(champ).toHaveAttribute('role', 'combobox');
    await champ.focus();
    await page.keyboard.type('al');
    await page.evaluate(() => { document.querySelector('.site-header').dataset.ancien = '1'; });
    ouvrirSession();
    await expect(page.locator('.site-header[data-ancien]')).toHaveCount(0);   // l'en-tête a été redessiné
    await expect(champ).toHaveValue('al');
    await expect(champ).toBeFocused();
    await page.keyboard.type('p');
    await expect(page.locator('#searchOptAll')).toHaveAttribute('href', /q=alp$/);
});
