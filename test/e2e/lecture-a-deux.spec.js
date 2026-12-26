'use strict';
// SOC-08 : deux écrans, la même page. Le hub est le vrai ; seule la source est
// simulée. Les deux écrans ont le même compte : c'est le cas du salon et du
// téléphone, et le registre ne fait pas de différence.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
const PLANCHE = '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000"><rect width="700" height="1000" fill="#fff"/></svg>';

async function ecran(browser, options = {}) {
    const ctx = await browser.newContext({ serviceWorkers: 'block', ...options }), page = await ctx.newPage();
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: Array.from({ length: 6 }, (_, i) => ({ url: `https://ici.invalid/${i + 1}.jpg` })) } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'c1', chapter: '1' }, { id: 'c2', chapter: '2' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-duo(\?|$)/, (r) => r.fulfill({ json: { id: 'm-duo', title: 'Série à deux', tags: [], langs: [], cover: '' } }));
    await page.route(/\.invalid/, (r) => r.fulfill({ body: PLANCHE, contentType: 'image/svg+xml' }));
    return { ctx, page };
}
const lire = async (page, suite = 'chapter=c1&page=2') => {
    await page.goto(`/chapitre.html?manga=m-duo&source=weebcentral&${suite}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.reader-page-img').first()).toHaveClass(/loaded/);
};
const surLaPage = (page, n) => expect(page.locator('.modebar-pct')).toContainText(`${Math.round((n / 6) * 100)}% lu`);
const ouvrirMenu = async (page) => { await page.locator('#btnReaderMore').click(); await page.getByRole('menuitem', { name: 'Lire à deux' }).click(); return page.getByRole('dialog', { name: 'Lire à deux' }); };

test('tourner la page d’un côté la tourne de l’autre, d’un chapitre au suivant', async ({ browser }) => {
    test.setTimeout(90000);
    const salon = await ecran(browser), tel = await ecran(browser, { viewport: { width: 390, height: 844 } });
    await Promise.all([lire(salon.page), lire(tel.page, 'chapter=c1&page=1')]);

    let f = await ouvrirMenu(salon.page);
    expect((await bloquantes(salon.page)).rapport).toBe('');
    await f.getByRole('button', { name: 'Commencer ici' }).click();
    const code = await salon.page.locator('.a-deux-grand').textContent();
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    await expect(salon.page.locator('#aDeuxQui')).toHaveText('En attente de l’autre écran');
    if (process.env.PHOTO) { await salon.page.waitForTimeout(600); await salon.page.screenshot({ path: '/tmp/duo1.png' }); }

    f = await ouvrirMenu(tel.page);
    if (process.env.PHOTO) { await tel.page.waitForTimeout(600); await tel.page.screenshot({ path: '/tmp/duo2.png' }); }
    await f.getByLabel('J’ai reçu un code').fill('ZZZZZZ');
    await f.getByRole('button', { name: 'Rejoindre' }).click();
    await expect(f.getByRole('alert')).toHaveText('Aucune lecture à deux ne porte ce code.');
    await f.getByLabel('J’ai reçu un code').fill(code.toLowerCase());
    await f.getByRole('button', { name: 'Rejoindre' }).click();
    await surLaPage(tel.page, 2);
    await expect(salon.page.locator('#aDeuxQui')).toHaveText('Avec ton autre appareil');
    await salon.page.keyboard.press('Escape');
    await expect(salon.page.locator('.mh-feuille')).toHaveCount(0);

    await salon.page.evaluate(() => window.goToPage(4));
    await surLaPage(tel.page, 4);
    await tel.page.evaluate(() => window.goToPage(3));
    await surLaPage(salon.page, 3);
    if (process.env.PHOTO) { await salon.page.screenshot({ path: '/tmp/duo3.png' }); await tel.page.screenshot({ path: '/tmp/duo4.png' }); }

    // Au chapitre suivant, l'autre suit, et la séance continue.
    await Promise.all([tel.page.waitForURL(/chapter=c2/), salon.page.locator('#btnNextChap').click()]);
    await expect(salon.page.locator('.a-deux-pastille')).toHaveText('Avec ton autre appareil');
    await expect(tel.page.locator('.a-deux-pastille')).toHaveCount(1);
    await tel.page.evaluate(() => window.goToPage(5));
    await surLaPage(salon.page, 5);

    // Partir ne ferme rien chez l'autre.
    await salon.page.locator('.a-deux-pastille').click();
    await salon.page.getByRole('button', { name: 'Arrêter' }).click();
    await expect(salon.page.locator('.a-deux-pastille')).toHaveCount(0);
    await expect(tel.page.locator('.a-deux-pastille')).toHaveText('En attente de l’autre écran');
    await salon.page.evaluate(() => window.goToPage(1));
    await tel.page.waitForTimeout(700);
    await surLaPage(tel.page, 5);
    await Promise.all([salon.ctx.close(), tel.ctx.close()]);
});

test('le lien d’invitation ouvre la même page, et le code n’y reste pas', async ({ browser }) => {
    const un = await ecran(browser), deux = await ecran(browser);
    await lire(un.page, 'chapter=c1&page=3');
    await (await ouvrirMenu(un.page)).getByRole('button', { name: 'Commencer ici' }).click();
    await un.page.getByRole('button', { name: 'Montrer le lien' }).click();
    const lien = await un.page.locator('#pqrLien').inputValue();
    expect(lien).toContain('avec=');
    await deux.page.goto(lien, { waitUntil: 'domcontentloaded' });
    await surLaPage(deux.page, 3);
    await expect(deux.page.locator('.a-deux-pastille')).toHaveText('Avec ton autre appareil');
    expect(deux.page.url()).not.toContain('avec=');
    // En défilement, les pages traversées ne repartent pas chez l'autre.
    await deux.page.locator('.modebar-btn[data-mode="scroll"]').click();
    await deux.page.waitForTimeout(1800);
    await un.page.evaluate(() => window.goToPage(6));
    await surLaPage(deux.page, 6);
    await un.page.waitForTimeout(1200);
    await surLaPage(un.page, 6);
    await Promise.all([un.ctx.close(), deux.ctx.close()]);
});
