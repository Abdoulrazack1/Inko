// LEC-22 : un son de fond qui suit la série, fabriqué par le navigateur.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block', locale: 'fr-FR', launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
async function servir(page, id, titre, tags) {
    await page.route(new RegExp(`/mangas/${id}(\\?|$)`), (r) => r.fulfill({ json: { id, title: titre, tags, authors: [], cover: '', status: 'ongoing', langs: ['fr'] } }));
    await page.route(new RegExp(`/mangas/${id}/chapters`), (r) => r.fulfill({ json: { results: [2, 1].map((n) => ({ id: `${id}-${n}`, chapter: n, title: `Chapitre ${n}`, lang: 'fr' })), total: 2 } }));
    await page.route(new RegExp(`/chapters/${id}-\\d/text`), (r) => r.fulfill({ json: { title: 'Chapitre', content: '<p>Le vent se leva sur la plaine.</p>'.repeat(20) } }));
    await page.route(new RegExp(`/chapters/${id}-\\d/pages`), (r) => r.fulfill({ json: { pages: [1, 2].map((n) => ({ page: n, url: `/api/image/${id}-${n}.png` })) } }));
    await page.route(new RegExp(`/image/${id}`), (r) => r.fulfill({ body: PIXEL, contentType: 'image/png' }));
}
const roman = (page, id, n = 1) => page.goto(`/lecture.html?manga=${id}&chapter=${id}-${n}&source=novelbin`);
const enCours = (page) => page.evaluate(() => window.MHSons?.enCours || '');
const feuille = (page) => page.getByRole('dialog', { name: 'Ambiance' });
async function ouvrir(page, menu = '#btnNovelPlus') {
    await page.locator(menu).click();
    await page.getByRole('menuitem', { name: 'Ambiance' }).click();
    await expect(feuille(page)).toBeVisible();
}

test('le son suit le genre, puis le choix fait pour chaque série', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await servir(page, 'amb-aventure', 'La route', ['Action', 'Adventure']);
    await servir(page, 'amb-peur', 'La cave', ['Horror']);

    // Éteinte, elle ne charge rien.
    await roman(page, 'amb-aventure');
    await expect(page.locator('#novelContent')).toContainText('Le vent se leva');
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => typeof window.MHSons)).toBe('undefined');

    await ouvrir(page);
    const f = feuille(page);
    await expect(f).toContainText('Vent d’après le genre « Action ».');
    await f.getByRole('switch', { name: 'Un son de fond pendant la lecture' }).check();
    await expect(f.getByRole('button', { name: 'Vent', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(await enCours(page)).toBe('vent');
    const a11y = await bloquantes(page);
    expect(a11y.nombre, a11y.rapport).toBe(0);

    // Un choix pour cette série seulement.
    await f.getByRole('button', { name: 'Feu de bois' }).click();
    await expect(f).toContainText('Feu de bois choisi par toi.');
    await expect(f.getByRole('button', { name: 'Feu de bois' })).toBeFocused();
    expect(await enCours(page)).toBe('feu');

    await roman(page, 'amb-peur');
    await expect.poll(() => enCours(page)).toBe('orage');
    await roman(page, 'amb-aventure', 2);
    await expect.poll(() => enCours(page)).toBe('feu');
    await ouvrir(page);
    await f.getByRole('button', { name: 'Revenir au choix d’Inko' }).click();
    await expect(f).toContainText('Vent d’après le genre « Action ».');
    await f.getByRole('button', { name: 'Aucun son pour cette série' }).click();
    await expect.poll(() => enCours(page)).toBe('');
});

test('dans le lecteur d’images aussi, et une station reste dans les lecteurs', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await servir(page, 'amb-manga', 'Le café', ['Slice of Life']);
    await page.route(/jazz-wr04/, (r) => r.fulfill({ body: Buffer.alloc(2000), contentType: 'audio/mpeg' }));
    await page.addInitScript(() => { HTMLMediaElement.prototype.play = function () { this.dispatchEvent(new Event('play')); return Promise.resolve(); }; });
    await page.goto('/chapitre.html?manga=amb-manga&chapter=amb-manga-1&source=mangadex');
    await ouvrir(page, '#btnReaderMore');
    const f = feuille(page);
    await f.getByRole('switch').check();
    expect(await enCours(page)).toBe('nuit');
    await f.getByRole('button', { name: 'Jazz Café' }).click();
    await expect(f).toContainText('Jazz Café choisi par toi.');
    await expect.poll(() => enCours(page)).toBe('');
    await expect(page.locator('#im-pill')).toBeVisible();
    // Quitter le lecteur l'arrête, y revenir la reprend.
    await page.goto('/aide.html');
    await page.waitForFunction(() => !!window.Music);
    await expect(page.locator('#inko-music')).toHaveCount(0);
    await page.goto('/chapitre.html?manga=amb-manga&chapter=amb-manga-2&source=mangadex');
    await expect(page.locator('#im-pill')).toBeVisible();
});

test('les neuf sons s’entendent, à un niveau proche, sans saturer', async ({ page }) => {
    await page.goto('/aide.html');
    await page.addScriptTag({ url: '/assets/js/ambiance-sons.js' });
    const mesures = await page.evaluate(() => Promise.all(window.MHSons.possibles.map(async (id) => {
        const b = await window.MHSons.rendre(id, 10), d = b.getChannelData(0);
        let s = 0, pic = 0, creux = 0;
        // Le début a droit à son attaque ; ensuite, aucune seconde ne se tait.
        for (let i = 0; i < 10; i++) {
            let e = 0;
            for (let k = i * 44100; k < (i + 1) * 44100; k++) { e += d[k] * d[k]; pic = Math.max(pic, Math.abs(d[k])); }
            s += e;
            if (i > 1 && Math.sqrt(e / 44100) < .002) creux++;
        }
        return { id, niveau: 20 * Math.log10(Math.sqrt(s / d.length)), pic, creux };
    })));
    expect(mesures).toHaveLength(9);
    for (const m of mesures) {
        expect(m.niveau, `${m.id} : niveau`).toBeGreaterThan(-34);
        expect(m.niveau, `${m.id} : niveau`).toBeLessThan(-12);
        expect(m.pic, `${m.id} : sature`).toBeLessThan(1);
        expect(m.creux, `${m.id} : se tait`).toBe(0);
    }
});
