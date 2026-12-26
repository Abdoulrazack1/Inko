// A11-07 : le texte d'une page, case par case, pour un lecteur d'écran ou à voix haute.
// Le moteur est simulé ; son dialogue avec le hub est dans server/test/moteurs.test.js.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });
// Deux cases en haut, une en bas. La case de droite est la plus foncée : ce qui part se reconnaît à la couleur.
const PLANCHE = '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000"><rect width="700" height="1000" fill="#fff"/>'
    + '<rect x="20" y="20" width="310" height="460" fill="#808080"/><rect x="370" y="20" width="310" height="460" fill="#505050"/><rect x="20" y="520" width="660" height="460" fill="#a0a0a0"/></svg>';
const DITS = { 80: 'WHO IS THERE?', 128: 'IT IS ME.', 160: '' };

async function ouvrir(page, { ailleurs = null, prefs = {} } = {}) {
    const lus = [];
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript((p) => {
        window.__dits = [];
        const faux = { getVoices: () => [], cancel() {}, speak(u) { window.__dits.push(u.text); setTimeout(() => u.onend?.(), 300); } };
        Object.defineProperty(window, 'speechSynthesis', { value: faux });
        window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
        window.addEventListener('DOMContentLoaded', () => { for (const [k, v] of Object.entries(p)) window.Storage.setPref(k, v); });
    }, prefs);
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: [1, 2, 3].map((i) => ({ url: `https://ici.invalid/${i}.jpg` })) } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'c1', chapter: '1' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-tp(\?|$)/, (r) => r.fulfill({ json: { id: 'm-tp', title: 'Série à lire', tags: [], langs: [], cover: '' } }));
    await page.route(/\.invalid/, (r) => r.fulfill({ body: PLANCHE, contentType: 'image/svg+xml' }));
    const reponse = page.waitForResponse(/\/api\/moteurs$/);
    await page.route(/\/api\/moteurs$/, (r) => r.fulfill({ json: { traduction: null, voix: null, texte: { langues: [{ code: 'en' }, { code: 'fr' }], ailleurs } } }));
    await page.route(/\/api\/lire-texte$/, async (r) => {
        const d = r.request().postDataJSON();
        const ton = await page.evaluate(async (b) => {
            const i = new Image(); i.src = 'data:image/png;base64,' + b; await i.decode();
            const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
            const g = c.getContext('2d'); g.drawImage(i, 0, 0);
            return g.getImageData(i.width >> 1, i.height >> 1, 1, 1).data[0];
        }, d.image);
        lus.push({ ton, epars: d.epars, langue: d.langue });
        return r.fulfill({ json: { texte: DITS[ton] ?? '?' } });
    });
    await page.goto('/chapitre.html?manga=m-tp&chapter=c1&source=weebcentral&page=1&mode=page', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.reader-page-img').first()).toHaveClass(/loaded/);
    await reponse;
    return lus;
}

test('la touche T lit les cases dans l’ordre, puis les dit', async ({ page }) => {
    const lus = await ouvrir(page);
    await page.keyboard.press('t');
    const feuille = page.getByRole('dialog', { name: 'Texte de la page' });
    await expect(feuille.getByRole('listitem')).toHaveText(['WHO IS THERE?', 'IT IS ME.']);
    // Un manga se lit de droite à gauche : la case foncée d'abord.
    expect(lus).toEqual([80, 128, 160].map((ton) => ({ ton, epars: true, langue: 'en' })));
    expect((await bloquantes(page)).rapport).toBe('');
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + '-page.png' });
    await feuille.getByRole('button', { name: 'Écouter' }).click();
    await expect(feuille.getByRole('button', { name: 'Arrêter' })).toBeVisible();
    await expect(feuille.getByRole('button', { name: 'Écouter' })).toBeVisible();
    expect(await page.evaluate(() => window.__dits)).toEqual(['WHO IS THERE?', 'IT IS ME.']);
    // Rouvrir ne renvoie rien au moteur.
    await page.keyboard.press('Escape');
    await expect(feuille).toHaveCount(0);
    await page.getByRole('button', { name: 'Plus d\'actions' }).click();
    await page.getByRole('menuitem', { name: /Texte de la page/ }).click();
    await expect(feuille.getByRole('listitem')).toHaveCount(2);
    expect(lus).toHaveLength(3);
});

test('demandé une fois, chaque page s’annonce et porte son texte', async ({ page }) => {
    await ouvrir(page, { prefs: { ecoute_pages: 'annonce' } });
    await expect(page.locator('#mh-live')).toHaveText('WHO IS THERE? IT IS ME.');
    await expect(page.locator('.reader-page-img[data-idx="0"]').first()).toHaveAttribute('alt', 'Page 1. WHO IS THERE? IT IS ME.');
    expect(await page.evaluate(() => window.__dits)).toEqual([]);
});

test('un moteur ailleurs ne reçoit aucune page sans accord', async ({ page }) => {
    const lus = await ouvrir(page, { ailleurs: 'ocr.exemple.org', prefs: { ecoute_pages: 'voix', ocr_accord: 'ocr.exemple.org' } });
    await page.keyboard.press('t');
    const feuille = page.getByRole('dialog', { name: 'Texte de la page' });
    await expect(feuille.locator('.lt-etat')).toContainText('ocr.exemple.org');
    expect(lus).toHaveLength(0);
    await feuille.getByRole('button', { name: 'Accepter' }).click();
    await expect(feuille.getByRole('listitem')).toHaveCount(2);
});
