'use strict';
// INT-06 : envoyer un livre à sa liseuse. Le hub d'essai n'a pas de serveur de
// courriel : ses réponses sont simulées, la conversion est la vraie. L'archive
// importée est supprimée à la fin.
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const ETAT = { possible: true, expediteur: 'hub@exemple.test', domaines: ['kindle.com'], pieceMax: 18 * 1048576 };

/** Deux planches ordinaires, puis une bande verticale de trois écrans. */
async function importer(page) {
    await page.goto('/import.html');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    return page.evaluate(async () => {
        const image = (w, h) => new Promise((ok) => {
            const c = document.createElement('canvas'); c.width = w; c.height = h;
            const g = c.getContext('2d');
            g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
            g.fillStyle = '#e4572e'; for (let y = 40; y < h; y += 200) g.fillRect(20, y, w - 40, 120);
            c.toBlob(ok, 'image/png');
        });
        const z = new window.JSZip();
        z.file('10.png', await image(300, 1400)); z.file('2.png', await image(300, 420)); z.file('1.png', await image(300, 420));
        z.file('__MACOSX/._1.png', 'x'); z.file('ComicInfo.xml', '<ComicInfo/>');
        const b = await z.generateAsync({ type: 'blob' });
        return (await window.API.local.upload(new File([b], 'essai-liseuse.cbz'), { title: 'Essai liseuse' })).id;
    });
}
const capturer = async (page, path) => { await page.waitForTimeout(700); await page.screenshot({ path }); };
const ouvrir = async (page, id) => {
    await page.locator(`[data-plus="${id}"]`).click();
    await page.getByRole('menuitem', { name: 'Envoyer à ma liseuse' }).click();
    return page.locator('.mh-feuille');
};

test('une archive d’images devient un EPUB à pages fixes, envoyé à l’adresse retenue', async ({ page }) => {
    test.setTimeout(60000);
    await passerPremierLancement(page, { consentement: true });
    const envois = [];
    let refus = null;
    await page.route('**/api/me/liseuse', (r) => {
        if (r.request().method() === 'GET') return r.fulfill({ json: ETAT });
        if (refus) return r.fulfill({ status: 403, json: refus });
        envois.push(r.request().postDataBuffer().toString('latin1'));
        return r.fulfill({ json: { ok: true } });
    });
    const id = await importer(page);
    try {
        await page.reload();
        const f = await ouvrir(page, id);
        await expect(page.getByRole('dialog', { name: 'Envoyer à ma liseuse' })).toBeVisible();
        await expect(f).toContainText('hub@exemple.test');
        if (process.env.INKO_CAPTURE) await capturer(page, process.env.INKO_CAPTURE);

        await f.getByRole('button', { name: 'Envoyer', exact: true }).click();
        await expect(f.getByRole('alert')).toHaveText('Écris d’abord l’adresse de ta liseuse.');
        await f.getByLabel('Adresse de ta liseuse').fill('voisin@exemple.test');
        refus = { error: 'Cette adresse n’est pas celle d’une liseuse.' };
        await f.getByRole('button', { name: 'Envoyer', exact: true }).click();
        await expect(f.getByRole('alert')).toHaveText('Cette adresse n’est pas celle d’une liseuse.');
        refus = null;
        await f.getByLabel('Adresse de ta liseuse').fill('moi@kindle.com');
        await f.getByRole('button', { name: 'Envoyer', exact: true }).click();
        await expect(f).toHaveCount(0);
        expect(envois).toHaveLength(1);
        expect(envois[0]).toContain('moi@kindle.com');
        expect(envois[0]).toContain('mimetypeapplication/epub+zip');

        // L'adresse est retenue, et le même livre s'enregistre.
        const g = await ouvrir(page, id);
        await expect(g.getByLabel('Adresse de ta liseuse')).toHaveValue('moi@kindle.com');
        const [fichier] = await Promise.all([page.waitForEvent('download'), g.getByRole('button', { name: 'Enregistrer le fichier' }).click()]);
        expect(fichier.suggestedFilename()).toBe('Essai liseuse.epub');
        const b64 = fs.readFileSync(await fichier.path()).toString('base64');
        const livre = await page.evaluate(async (d) => {
            const z = await window.JSZip.loadAsync(d, { base64: true });
            const opf = await z.file('OEBPS/content.opf').async('string');
            const xml = [...Object.keys(z.files)].filter((n) => /\.(opf|xhtml|xml)$/.test(n));
            const casses = [];
            for (const n of xml) if (new DOMParser().parseFromString(await z.file(n).async('string'), 'application/xml').querySelector('parsererror')) casses.push(n);
            const img = await window.createImageBitmap(new Blob([await z.file('OEBPS/img/0001.jpg').async('uint8array')]));
            const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
            const x = c.getContext('2d'); x.drawImage(img, 0, 0);
            const [r, v, b] = x.getImageData(150, 100, 1, 1).data;
            return { images: Object.keys(z.files).filter((n) => /\.jpg$/.test(n)).length, casses, opf, taille: [img.width, img.height], gris: Math.max(r, v, b) - Math.min(r, v, b) };
        }, b64);
        expect(livre.casses).toEqual([]);
        expect(livre.images, 'deux planches, et la bande coupée').toBeGreaterThanOrEqual(5);
        expect(livre.taille).toEqual([300, 420]);
        expect(livre.gris).toBeLessThan(6);
        expect(livre.opf).toContain('page-progression-direction="rtl"');
        expect(livre.opf).toContain('<dc:title>Essai liseuse</dc:title>');
    } finally {
        await page.evaluate((i) => window.API.local.remove(i), id);
    }
});

test('un hub sans courriel propose le fichier, sans demander d’adresse', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await passerPremierLancement(page, { consentement: true });
    await page.route('**/api/me/liseuse', (r) => r.fulfill({ json: { ...ETAT, possible: false, expediteur: null } }));
    const id = await importer(page);
    try {
        await page.reload();
        const f = await ouvrir(page, id);
        await expect(f).toContainText('Ce hub ne sait pas encore envoyer de courriels.');
        await expect(f.getByLabel('Adresse de ta liseuse')).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (process.env.INKO_CAPTURE_TEL) await capturer(page, process.env.INKO_CAPTURE_TEL);
        const [fichier] = await Promise.all([page.waitForEvent('download'), f.getByRole('button', { name: 'Enregistrer le fichier' }).click()]);
        expect(fichier.suggestedFilename()).toBe('Essai liseuse.epub');
        await expect(f).toHaveCount(0);
    } finally {
        await page.evaluate((i) => window.API.local.remove(i), id);
    }
});

test('téléchargements : un roman et une série d’images partent depuis leur menu', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route('**/api/me/liseuse', (r) => r.fulfill({ json: { ...ETAT, possible: false, expediteur: null } }));
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
        const chap = (mangaId, titre, n, extra) => ({ mangaId, mangaTitle: titre, chapterId: `${mangaId}-${n}`, chapterNum: n, source: 'x', savedAt: Date.now(), pages: [], count: 1, ...extra });
        const metas = [
            chap('rom', 'Le voyage', 2, { kind: 'novel', chapterTitle: 'La mer', text: '<p>Au <em>large</em></p>' }),
            chap('rom', 'Le voyage', 1, { kind: 'novel', chapterTitle: 'Le port', text: 'Premier paragraphe.\n\nDeuxième & dernier.' }),
            chap('img', 'Alpha', 1, { pages: ['https://img.exemple/a.png', 'https://img.exemple/perdue.png'] }),
        ];
        window.__pret = (async () => {
            const c = document.createElement('canvas'); c.width = 60; c.height = 90; c.getContext('2d').fillRect(0, 0, 60, 90);
            const b = await new Promise((ok) => c.toBlob(ok, 'image/png'));
            await (await caches.open('inko-offline')).put('https://img.exemple/a.png', new Response(b, { headers: { 'content-type': 'image/png' } }));
        })();
        const groupes = () => ['rom', 'img'].map((id) => ({ mangaId: id, mangaTitle: metas.find((m) => m.mangaId === id).mangaTitle, chapters: metas.filter((m) => m.mangaId === id) }));
        Object.assign(window.Downloads, { list: async () => structuredClone(metas), byManga: async () => groupes(), count: async () => 3, sizeByManga: async () => [], verifier: null });
    }));
    await page.goto('/downloads.html');
    await page.evaluate(() => window.__pret);
    const envoyer = async (titre) => {
        await page.getByRole('button', { name: `Actions pour ${titre}` }).click();
        await page.getByRole('menuitem', { name: 'Envoyer à ma liseuse' }).click();
        const [fichier] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog').getByRole('button', { name: 'Enregistrer le fichier' }).click()]);
        expect(fichier.suggestedFilename()).toBe(`${titre}.epub`);
        await expect(page.locator('.mh-feuille')).toHaveCount(0);
        return page.evaluate(async (d) => {
            const z = await window.JSZip.loadAsync(d, { base64: true });
            const textes = [];
            for (const n of Object.keys(z.files).filter((x) => /\.xhtml$/.test(x)).sort()) textes.push(await z.file(n).async('string'));
            return { noms: Object.keys(z.files), texte: textes.join('\n') };
        }, fs.readFileSync(await fichier.path()).toString('base64'));
    };
    const roman = await envoyer('Le voyage');
    expect(roman.texte).toContain('<p>Deuxième &amp; dernier.</p>');
    expect(roman.texte).toContain('<p>Au <em>large</em></p>');
    expect(roman.texte.indexOf('Premier paragraphe')).toBeLessThan(roman.texte.indexOf('large'));
    const images = await envoyer('Alpha');
    expect(images.noms.filter((n) => /\.jpg$/.test(n)), 'la planche perdue n’est pas inventée').toHaveLength(1);

    // Les autres actions du menu : l'archive, et pas d'archive pour un roman.
    await page.getByRole('button', { name: 'Actions pour Le voyage' }).click();
    await expect(page.getByRole('menuitem', { name: 'Exporter en CBZ' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Actions pour Alpha' }).click();
    const [cbz] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Exporter en CBZ' }).click()]);
    expect(cbz.suggestedFilename()).toBe('Alpha.cbz');
    await page.evaluate(() => caches.delete('inko-offline'));
});
