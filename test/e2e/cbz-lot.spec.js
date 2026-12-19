'use strict';
// DL-08 : exporter plusieurs séries téléchargées en CBZ, en un lot, avec
// ComicInfo. Les pages sont posées dans le cache hors ligne de la page (de
// vraies images PNG) ; la liste des chapitres est simulée. Rien n'est écrit
// sur le hub.
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

test.use({ serviceWorkers: 'block' });

// Un PNG 1×1 valide.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('téléchargements : trois séries choisies, une archive avec un CBZ par série', async ({ page }) => {
    test.setTimeout(60000);
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript((png) => document.addEventListener('DOMContentLoaded', () => {
        const chap = (mangaId, titre, n, pages, extra = {}) => ({ mangaId, mangaTitle: titre, chapterId: `${mangaId}-${n}`, chapterNum: n, source: 'mangadex', lang: 'fr',
            pages: Array.from({ length: pages }, (_, i) => `https://img.exemple/${mangaId}/${n}/${i}.png`), savedAt: Date.now(), ...extra });
        const metas = [chap('cbzA', 'Alpha', 1, 2), chap('cbzA', 'Alpha', 2, 1), chap('cbzB', 'Bêta', 1, 3),
            chap('cbzC', 'Roman', 1, 0, { kind: 'novel', pages: [] }), chap('cbzD', 'Alpha', 5, 1)];
        window.__pret = (async () => {
            const c = await caches.open('inko-offline');
            const octets = Uint8Array.from(atob(png), (x) => x.charCodeAt(0));
            for (const m of metas) for (const u of m.pages) await c.put(u, new Response(new Blob([octets], { type: 'image/png' }), { headers: { 'content-type': 'image/png' } }));
        })();
        const groupes = () => [...new Set(metas.map((m) => m.mangaId))].map((id) => ({ mangaId: id, mangaTitle: metas.find((m) => m.mangaId === id).mangaTitle, chapters: metas.filter((m) => m.mangaId === id) }));
        Object.assign(window.Downloads, { list: async () => structuredClone(metas), byManga: async () => groupes(), count: async () => metas.length,
            sizeByManga: async () => groupes().map((g) => ({ mangaId: g.mangaId, bytes: 2048 })), verifier: null });
    }), PNG);
    await page.goto('/downloads.html');
    await page.evaluate(() => window.__pret);
    await expect(page.locator('.dl-group')).toHaveCount(4);
    await page.locator('#dlChoisir').click();
    await expect(page.locator('#dlLotCbz')).toBeDisabled();
    for (const id of ['cbzA', 'cbzB', 'cbzC', 'cbzD']) await page.locator(`.dl-coche[value="${id}"]`).check();

    await page.evaluate(() => { window.__toasts = []; const t = MH.toast; MH.toast = (m, ...r) => { window.__toasts.push(m); return t?.(m, ...r); }; });
    const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('#dlLotCbz').click()]);
    expect(fichier.suggestedFilename()).toMatch(/^inko-cbz-\d{4}-\d{2}-\d{2}\.zip$/);
    await expect.poll(() => page.evaluate(() => window.__toasts.join(' | '))).toMatch(/\.zip : 3 série\(s\), 4 chapitre\(s\), 7 page\(s\) — 1 série\(s\) sans image, écartée\(s\)$/);
    await expect(page.locator('#dlLot')).toBeHidden();

    // Le contenu, relu avec le même JSZip que la page.
    const b64 = fs.readFileSync(await fichier.path()).toString('base64');
    const contenu = await page.evaluate(async (donnees) => {
        const zip = await window.JSZip.loadAsync(donnees, { base64: true });
        const noms = Object.keys(zip.files).sort();
        const alpha = await window.JSZip.loadAsync(await zip.file('Alpha.cbz').async('uint8array'));
        return { noms, alpha: Object.keys(alpha.files).sort(), info: await alpha.file('ComicInfo.xml').async('string') };
    }, b64);
    expect(contenu.noms).toEqual(['Alpha (2).cbz', 'Alpha.cbz', 'Bêta.cbz']);
    expect(contenu.alpha).toEqual(['Chapitre 0001.0/', 'Chapitre 0001.0/001.png', 'Chapitre 0001.0/002.png', 'Chapitre 0002.0/', 'Chapitre 0002.0/001.png', 'ComicInfo.xml']);
    expect(contenu.info).toContain('<Series>Alpha</Series>');
    expect(contenu.info).toContain('<Count>2</Count>');
    expect(contenu.info).toContain('<PageCount>3</PageCount>');
    expect(contenu.info).toContain('<LanguageISO>fr</LanguageISO>');
    await page.evaluate(() => caches.delete('inko-offline'));
});
