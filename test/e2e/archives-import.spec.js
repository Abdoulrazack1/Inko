// FMT-01 : CBR, CB7 et CBT s'importent, convertis en CBZ dans le navigateur.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { passerPremierLancement } = require('../helpers/e2e');
const { rar4, tar, planches } = require('../helpers/archives');
test.use({ serviceWorkers: 'block' });

async function importer(page, fichiers) {
    await page.locator('#imFile').setInputFiles(fichiers);
    await expect(page.locator('.im-q-item.encours')).toHaveCount(0, { timeout: 30000 });
}

// Le CBZ rangé sur le hub : planches dans l'ordre de lecture, parasites écartés.
async function contenuRange(page, titre) {
    return page.evaluate(async (t) => {
        const liste = await window.API.local.list();
        const e = (Array.isArray(liste) ? liste : liste.items || []).find((x) => (x.title || '').includes(t));
        if (!e) return null;
        const r = await fetch(window.API.local.fileUrl(e.id), { credentials: 'include' });
        const zip = await window.JSZip.loadAsync(await r.arrayBuffer());
        return { id: e.id, type: e.type, meta: e.meta, noms: Object.keys(zip.files).filter((n) => !zip.files[n].dir) };
    }, titre);
}

test('un CBR et un CBT deviennent des CBZ lisibles, planches dans l’ordre', async ({ page }) => {
    test.setTimeout(90000);
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/import.html');
    await expect(page.locator('#imDrop')).toContainText('CBR');
    const ids = [];
    try {
        await importer(page, [
            { name: 'essai-rar.cbr', mimeType: 'application/vnd.comicbook-rar', buffer: rar4(planches('Essai RAR')) },
            { name: 'essai-tar.cbt', mimeType: 'application/x-tar', buffer: tar(planches('Essai TAR')) },
        ]);
        await expect(page.locator('.im-q-item.ok')).toHaveCount(2);
        // FMT-03 : le titre vient du ComicInfo.xml (série et numéro), pas du nom du fichier.
        for (const titre of ['Essai RAR n° 1', 'Essai TAR n° 1']) {
            const c = await contenuRange(page, titre);
            expect(c, titre).not.toBe(null);
            ids.push(c.id);
            expect(c.type).toBe('cbz');
            expect(c.meta).toMatchObject({ serie: titre.replace(' n° 1', ''), numero: '1', auteurs: ['Autrice Essai'], genres: ['Test'] });
            expect(c.noms).toEqual(['ComicInfo.xml', 'Tome 1/1.png', 'Tome 1/2.png', 'Tome 1/10.png']);
        }
        // Le lecteur l'ouvre comme n'importe quel CBZ.
        await page.goto(`/localreader.html?id=${encodeURIComponent(ids[0])}`);
        await expect(page.locator('img').first()).toBeVisible({ timeout: 20000 });
    } finally {
        await page.evaluate(async (l) => { for (const id of l) await window.API.local.remove(id).catch(() => {}); }, ids).catch(() => {});
    }
});

test('un CB7 est converti, une archive sans image est refusée clairement', async ({ page }) => {
    test.setTimeout(90000);
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/import.html');
    // Un TAR ou un RAR stocké s'écrivent à la main ; le 7z, non : celui-ci vient
    // de py7zr (LZMA2), avec les mêmes planches que planches().
    const septZip = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'archives', 'essai.cb7'));
    const ids = [];
    try {
        await importer(page, [
            { name: 'essai-7z.cb7', mimeType: 'application/x-7z-compressed', buffer: septZip },
            { name: 'vide.cbr', mimeType: 'application/vnd.comicbook-rar', buffer: rar4([['lisez-moi.txt', Buffer.from('rien')]]) },
        ]);
        await expect(page.locator('.im-q-item.ok')).toHaveCount(1);
        await expect(page.locator('.im-q-item.echec')).toContainText('Aucune image dans cette archive.');
        const c = await contenuRange(page, 'Essai n° 1');
        expect(c).not.toBe(null);
        ids.push(c.id);
        expect(c.noms).toEqual(['ComicInfo.xml', 'Tome 1/1.png', 'Tome 1/2.png', 'Tome 1/10.png']);
    } finally {
        await page.evaluate(async (l) => { for (const id of l) await window.API.local.remove(id).catch(() => {}); }, ids).catch(() => {});
    }
});
