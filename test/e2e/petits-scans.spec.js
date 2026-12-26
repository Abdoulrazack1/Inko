// LEC-14 : un petit scan redessiné deux fois plus grand. Le vrai réseau tourne, sur le processeur.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block', launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });

const ouvrir = async (page, prefs = {}) => {
    await passerPremierLancement(page, { consentement: true });
    // Une planche dessinée en 800 × 1100, réduite de moitié en JPEG médiocre : un mauvais scan dont on connaît l'original.
    const scan = Buffer.from(await page.evaluate(() => {
        const o = document.createElement('canvas'), c = document.createElement('canvas');
        o.width = 800; o.height = 1100; c.width = 400; c.height = 550;
        window['dessiner'](o);
        const g = c.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(o, 0, 0, 400, 550);
        return c.toDataURL('image/jpeg', .5).split(',')[1];
    }).catch(() => ''), 'base64');
    return { scan, prefs };
};
const DESSIN = () => {
    window['dessiner'] = (o) => {
        const g = o.getContext('2d');
        let s = 7;
        const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
        g.fillStyle = '#fff'; g.fillRect(0, 0, 800, 1100); g.strokeStyle = '#000';
        for (let i = 0; i < 40; i++) { g.lineWidth = 1 + R() * 5; g.beginPath(); g.moveTo(R() * 800, R() * 1100); g.bezierCurveTo(R() * 800, R() * 1100, R() * 800, R() * 1100, R() * 800, R() * 1100); g.stroke(); }
    };
};
async function lecteur(page, prefs) {
    await page.addInitScript(DESSIN);
    await page.addInitScript((p) => window.addEventListener('DOMContentLoaded', () => { for (const [k, v] of Object.entries(p)) window.Storage.setPref(k, v); }), prefs);
    await page.goto('/offline.html');
    const { scan } = await ouvrir(page);
    expect(scan.length).toBeGreaterThan(1000);
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: [1, 2].map((i) => ({ url: `https://ici.invalid/${i}.jpg` })) } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'c1', chapter: '1' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-ps(\?|$)/, (r) => r.fulfill({ json: { id: 'm-ps', title: 'Vieux scans', tags: [], langs: [], cover: '' } }));
    await page.route(/\.invalid/, (r) => r.fulfill({ body: scan, contentType: 'image/jpeg' }));
    await page.goto('/chapitre.html?manga=m-ps&chapter=c1&source=weebcentral&page=1&mode=page', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.reader-page-img').first()).toHaveClass(/loaded/);
}

test('le réglage redessine la planche, plus près de l’original qu’un simple agrandissement', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await lecteur(page, { reader_net: '1' });
    const img = page.locator('.reader-page-img').first();
    await expect(img).toHaveAttribute('src', /^blob:/, { timeout: 30000 });
    // Au lieu de rester à 400 points de large, elle remplit la hauteur.
    expect((await img.boundingBox()).width).toBeGreaterThan(550);
    const ecarts = await img.evaluate(async (i) => {
        const el = /** @type {HTMLImageElement} */ (i), o = document.createElement('canvas');
        o.width = 800; o.height = 1100;
        window['dessiner'](o);
        const vrai = o.getContext('2d').getImageData(0, 0, 800, 1100).data;
        const ecart = async (src) => {
            const im = new Image(); im.src = src; await im.decode();
            const c = document.createElement('canvas'); c.width = 800; c.height = 1100;
            const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, 800, 1100);
            const d = g.getImageData(0, 0, 800, 1100).data;
            let s = 0; for (let k = 0; k < d.length; k += 4) s += (d[k] - vrai[k]) ** 2;
            return s;
        };
        return { nette: await ecart(el.src), lisse: await ecart(el.dataset.origine) };
    });
    expect(ecarts.nette).toBeLessThan(ecarts.lisse * .6);
    // Éteindre rend l'original.
    await page.keyboard.press('s');
    await page.getByRole('tab', { name: 'Image' }).click();
    await page.getByLabel('Redessiner les petits scans').click({ force: true });
    await expect(img).not.toHaveAttribute('src', /^blob:/);
    await expect.poll(() => img.evaluate((i) => /** @type {HTMLImageElement} */ (i).naturalWidth)).toBe(400);
});

test('le menu montre l’avant et l’après, sans rien changer à la planche', async ({ page }) => {
    await lecteur(page, {});
    const img = page.locator('.reader-page-img').first();
    await img.click({ button: 'right', position: { x: 120, y: 200 }, force: true });
    await page.getByRole('menuitem', { name: 'Netteté : avant et après' }).click();
    const feuille = page.getByRole('dialog', { name: 'Avant et après' });
    const curseur = feuille.getByRole('slider', { name: 'Avant, après' });
    await expect(curseur).toBeVisible({ timeout: 30000 });
    await curseur.fill('30');
    expect(await feuille.locator('.net-apres').evaluate((c) => getComputedStyle(c).clipPath)).toContain('30%');
    expect((await bloquantes(page)).rapport).toBe('');
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + '-net.png' });
    expect(await img.evaluate((i) => /** @type {HTMLImageElement} */ (i).naturalWidth)).toBe(400);
    await feuille.getByLabel('Redessiner tous les petits scans').check();
    await page.keyboard.press('Escape');
    await expect(img).toHaveAttribute('src', /^blob:/, { timeout: 30000 });
});
