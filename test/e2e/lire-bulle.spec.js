// LEC-15, LEC-16 : tracer un cadre autour d'une bulle, lire son texte, le copier, le traduire.
// Le moteur est simulé ; son dialogue avec le hub est dans server/test/moteurs.test.js.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
// Une bulle noire au milieu d'une planche blanche : ce qui part se vérifie à la couleur.
const PLANCHE = '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000"><rect width="700" height="1000" fill="#fff"/><rect x="200" y="300" width="200" height="100" fill="#000"/></svg>';

async function ouvrir(page, texte = { langues: [{ code: 'en' }, { code: 'fr' }], ailleurs: null }) {
    const lus = [];
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: [1, 2, 3].map((i) => ({ url: `https://ici.invalid/${i}.jpg` })) } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'c1', chapter: '1' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-lb(\?|$)/, (r) => r.fulfill({ json: { id: 'm-lb', title: 'Série à bulles', tags: [], langs: [], cover: '' } }));
    await page.route(/\.invalid/, (r) => r.fulfill({ body: PLANCHE, contentType: 'image/svg+xml' }));
    const reponse = page.waitForResponse(/\/api\/moteurs$/);
    await page.route(/\/api\/moteurs$/, (r) => r.fulfill({ json: { traduction: { langues: [{ code: 'en', vers: ['fr'] }, { code: 'fr', vers: ['en'] }], ailleurs: null }, voix: null, texte } }));
    await page.route(/\/api\/lire-texte$/, (r) => { const d = r.request().postDataJSON(); lus.push(d); return r.fulfill({ json: { texte: d.langue === 'fr' ? 'BONJ0UR' : 'HELL0 THERE' } }); });
    await page.route(/\/api\/traduire$/, (r) => r.fulfill({ json: { textes: r.request().postDataJSON().textes.map((t) => `[fr] ${t}`) } }));
    await page.goto('/chapitre.html?manga=m-lb&chapter=c1&source=weebcentral&page=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.reader-page-img').first()).toHaveClass(/loaded/);
    await reponse;
    return lus;
}
async function commencer(page) {
    await page.locator('.reader-page-img').first().click({ button: 'right', position: { x: 60, y: 60 }, force: true });
    await page.getByRole('menuitem', { name: 'Lire une bulle' }).click();
    await expect(page.locator('.lt-cadre')).toBeFocused();
}

test('tracer, corriger, copier, traduire', async ({ page }) => {
    const lus = await ouvrir(page);
    await commencer(page);
    expect((await bloquantes(page)).rapport).toBe('');
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + '-1.png' });
    const b = await page.locator('.reader-page-img').first().boundingBox();
    const px = (x, y) => [b.x + b.width * x / 700, b.y + b.height * y / 1000];
    await page.mouse.move(...px(210, 310));
    await page.mouse.down();
    await page.mouse.move(...px(300, 350), { steps: 3 });
    await page.mouse.move(...px(390, 390), { steps: 3 });
    await page.mouse.up();
    const champ = page.getByLabel('Texte lu');
    await expect(champ).toHaveValue('HELL0 THERE');
    // Le morceau envoyé est la bulle seule : tout y est noir, et il est plus grand que l'original.
    const vu = await page.evaluate(async (d) => {
        const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode();
        const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
        const g = c.getContext('2d'); g.drawImage(i, 0, 0);
        const p = g.getImageData(2, 2, c.width - 4, c.height - 4).data;
        let clair = 0; for (let k = 0; k < p.length; k += 4) if (p[k] > 40) clair++;
        return { clair, l: i.width, h: i.height };
    }, lus[0].image);
    expect(vu.clair).toBe(0);
    expect(vu.l).toBeGreaterThan(400);
    expect(lus[0]).toMatchObject({ langue: 'en', vertical: false });

    await champ.fill('HELLO THERE');
    const feuille = page.getByRole('dialog', { name: 'Texte de la bulle' });
    await feuille.getByRole('button', { name: 'Copier' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('HELLO THERE');
    await feuille.getByRole('button', { name: 'Traduire' }).click();
    await expect(feuille.locator('.lt-traduit')).toHaveText('[fr] HELLO THERE');
    expect((await bloquantes(page)).rapport).toBe('');
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + '-2.png' });
    // Une autre langue relit le même morceau, et se retient pour la série.
    await feuille.getByLabel('Langue du texte').selectOption('fr');
    await expect(champ).toHaveValue('BONJ0UR');
    expect(lus[1].image).toBe(lus[0].image);
    expect(await page.evaluate(() => window.Storage.getPref('ocr_langues')['m-lb'])).toBe('fr');
});

test('au clavier, et Échap ne change rien', async ({ page }) => {
    const lus = await ouvrir(page);
    await commencer(page);
    const cadre = page.locator('.lt-cadre'), avant = await cadre.boundingBox();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    const apres = await cadre.boundingBox();
    expect([Math.round(apres.x - avant.x), Math.round(apres.height - avant.height)]).toEqual([16, 16]);
    await page.keyboard.press('Escape');
    await expect(page.locator('.lt-voile')).toHaveCount(0);
    expect(lus).toHaveLength(0);
    await commencer(page);
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Texte lu')).toHaveValue('HELL0 THERE');
});

test('un moteur ailleurs demande l’accord ; sans moteur, rien n’est proposé', async ({ page }) => {
    const lus = await ouvrir(page, { langues: [{ code: 'en' }], ailleurs: 'ocr.exemple.org' });
    await commencer(page);
    await page.keyboard.press('Enter');
    await expect(page.locator('.lt-etat')).toContainText('ocr.exemple.org');
    expect(lus).toHaveLength(0);
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.getByLabel('Texte lu')).toHaveValue('HELL0 THERE');
    await ouvrir(page, null);
    await page.locator('.reader-page-img').first().click({ button: 'right', position: { x: 60, y: 60 }, force: true });
    await expect(page.getByRole('menuitem', { name: 'Recharger la planche' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Lire une bulle' })).toHaveCount(0);
});
