// ============================================================
// site.spec.js — la page de présentation et sa démonstration (HUB-11)
// ------------------------------------------------------------
// Le site est construit dans un dossier jetable et servi par un hébergement de
// fichiers en miniature. Deux promesses sont tenues ici : la démonstration se
// lit pour de vrai, et elle ne parle à aucun autre site.
// ============================================================
'use strict';
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { construire, servir } = require('../../scripts/build/gen-site');
const { bloquantes } = require('../helpers/axe');

let dossier, serveur, base;
test.beforeAll(async () => {
    dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-site-'));
    construire(dossier);
    serveur = await servir(0, dossier);
    base = `http://127.0.0.1:${serveur.address().port}`;
});
test.afterAll(() => { serveur?.close(); fs.rmSync(dossier, { recursive: true, force: true }); });

/** Une page qui note ce qui sort du site, ce qui manque et ce qui casse. */
async function ouvrir(browser, options) {
    const ctx = await browser.newContext(options);
    const page = await ctx.newPage();
    const ennuis = [];
    page.on('request', (r) => { if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) ennuis.push('dehors : ' + r.url()); });
    page.on('response', (r) => { if (r.status() >= 400) ennuis.push(`${r.status()} : ${r.url()}`); });
    page.on('pageerror', (e) => ennuis.push('erreur : ' + e.message));
    return { ctx, page, ennuis };
}

for (const [nom, viewport] of [['PC', { width: 1440, height: 900 }], ['téléphone', { width: 360, height: 780 }]]) {
    test(`la présentation tient sur ${nom} et mène à la démonstration`, async ({ browser }) => {
        const { ctx, page, ennuis } = await ouvrir(browser, { viewport });
        await page.goto(base + '/');
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
        for (const [texte, motif] of [['Télécharger pour Windows', /\/Inko-Setup\.exe$/], ['Télécharger pour Android', /\.apk$/]]) {
            await expect(page.getByRole('link', { name: texte })).toHaveAttribute('href', motif);
        }
        await page.locator('.installer').scrollIntoViewIfNeeded();
        await expect.poll(() => page.evaluate(() => [...document.images].filter((i) => !i.complete || !i.naturalWidth).length)).toBe(0);

        await page.getByRole('link', { name: 'Essayer sans installer' }).click();
        await expect(page.locator('main')).toContainText('Le Passeur de lune');
        await expect(page.locator('.site-demo')).toBeVisible();
        expect(ennuis).toEqual([]);
        await ctx.close();
    });
}

test('la présentation reste lisible par un lecteur d’écran', async ({ browser }) => {
    // axe s'injecte dans la page : seul cet essai lève la CSP.
    const ctx = await browser.newContext({ bypassCSP: true });
    const page = await ctx.newPage();
    await page.goto(base + '/');
    const { nombre, rapport } = await bloquantes(page);
    expect(nombre, rapport).toBe(0);
    await ctx.close();
});

test('les onglets de la démonstration ont tous quelque chose à montrer', async ({ browser }) => {
    const { ctx, page, ennuis } = await ouvrir(browser);
    await page.goto(base + '/profil.html#tab-history');
    await expect(page.locator('#historyTimeline')).toContainText('Le Passeur de lune');
    // Sans PC, personne d'autre ne voit ce profil.
    await expect(page.getByRole('link', { name: 'Confidentialité' }).and(page.locator('[data-tab]'))).toHaveCount(0);
    await page.goto(base + '/bibliotheque.html#updates');
    await expect(page.locator('#updChrono')).toContainText('Sabre de papier');
    await expect(page.locator('#updList .etat-vide, #updList [data-sorties-vide]')).toHaveCount(0);
    // Rien de sorti : l'onglet le dit.
    await page.evaluate(() => { const m = JSON.parse(localStorage.getItem('inko_moi_local')); m.favorites.forEach((f) => { delete f.latestAt; }); localStorage.setItem('inko_moi_local', JSON.stringify(m)); });
    await page.reload();
    await expect(page.locator('#updList')).toContainText('Rien de sorti ce mois-ci');
    // Un guillemet reste collé à son mot.
    await page.goto(base + '/parametres.html#lecture');
    await expect.poll(() => page.evaluate(() => /« /.test(document.querySelector('main').textContent))).toBe(false);
    expect(ennuis).toEqual([]);
    await ctx.close();
});

test('dans la démonstration, on lit une planche et une fable, et la bibliothèque suit', async ({ browser }) => {
    const { ctx, page, ennuis } = await ouvrir(browser);
    await page.goto(base + '/serie.html?id=dessin-0&source=demo');
    await expect(page.getByRole('heading', { name: 'Le Passeur de lune' })).toBeVisible();

    await page.goto(base + '/catalogue.html?q=kanda');
    await expect(page.locator('main')).toContainText('Minuit à Kanda');

    await page.goto(base + '/chapitre.html?manga=dessin-0&chapter=dessin-0~10&source=demo');
    await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('#readerPagesArea img')].some((i) => i.naturalWidth > 0))).toBe(true);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('inko_moi_local')).progress['dessin-0'].chapterId)).toBe('dessin-0~10');

    await page.goto(base + '/lecture.html?manga=fables&chapter=fables~2&source=demo-textes');
    await expect(page.locator('body')).toContainText('Maître Corbeau, sur un arbre perché');

    expect(ennuis).toEqual([]);
    await ctx.close();
});

test('toutes les pages de la démonstration s’ouvrent sans rien casser', async ({ browser }) => {
    const { ctx, ennuis } = await ouvrir(browser);
    // offline et connexion ne servent qu'avec un PC ; 404 et index sont celles du site.
    const pages = fs.readdirSync(dossier).filter((f) => f.endsWith('.html') && !/^(?:index|offline|connexion|404|u)\.html$/.test(f));
    await Promise.all([0, 1, 2, 3].map(async () => {
        const page = await ctx.newPage();
        page.on('pageerror', (e) => ennuis.push(`${new URL(page.url()).pathname} : ${e.message}`));
        while (pages.length) { await page.goto(`${base}/${pages.shift()}`); await page.waitForTimeout(400); }
    }));
    expect(ennuis).toEqual([]);
    await ctx.close();
});
