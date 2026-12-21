'use strict';
// BIB-06 : marquer lu, télécharger et exporter une sélection de la
// bibliothèque. Les favoris, les chapitres et les marquages sont simulés :
// rien n'est écrit dans la base de test, et la file de téléchargement est
// observée sans lancer de vrai téléchargement.
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

test.use({ serviceWorkers: 'block' });

test('sélection : marquer lu (et annuler), télécharger, exporter', async ({ page }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await passerPremierLancement(page, { consentement: true });
    const favs = [
        { mangaId: 'lotA', title: 'Alpha', source: 'mangadex', status: 'reading', cover: '', category: 'Action', etiquettes: ['=danger'] },
        { mangaId: 'lotB', title: 'Bêta; "deux"', source: 'mangadex', status: 'planned', cover: '' },
    ];
    const chapitres = {
        lotA: [{ id: 'a1', chapter: '1' }, { id: 'a2', chapter: '2' }, { id: 'a3', chapter: '3' }],
        lotB: [{ id: 'b1', chapter: '1' }, { id: 'b2', chapter: '2' }],
    };
    let lus = { lotA: [{ chapterId: 'a1' }] };
    const marques = [];
    const retires = [];
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: favs }));
    await page.route(/\/sources\/mangadex\/mangas\/(lot[AB])\/chapters/, (r) => {
        const id = r.request().url().match(/mangas\/(lot[AB])\//)[1];
        r.fulfill({ json: { results: chapitres[id] } });
    });
    await page.route(/\/me\/read-chapters(\?|$)/, (r) => r.fulfill({ json: lus }));
    await page.route(/\/me\/read-chapters\/bulk$/, (r) => {
        const b = r.request().postDataJSON();
        marques.push(b);
        lus[b.mangaId] = [...(lus[b.mangaId] || []), ...b.chapters.map(c => ({ chapterId: c.chapterId }))];
        r.fulfill({ json: { ok: true, count: b.chapters.length } });
    });
    await page.route(/\/me\/read-chapters\/unmark-bulk$/, (r) => {
        const b = r.request().postDataJSON();
        retires.push(b);
        lus[b.mangaId] = (lus[b.mangaId] || []).filter(c => !b.chapterIds.includes(c.chapterId));
        r.fulfill({ json: { ok: true } });
    });

    await page.goto('/bibliotheque.html');
    await expect(page.locator('[data-manga-id="lotA"]')).toBeVisible();
    const choisirTout = async () => {
        await page.locator('#btnLibSelect').click();
        await page.locator('[data-manga-id="lotA"]').click();
        await page.locator('[data-manga-id="lotB"]').click();
        await expect(page.locator('#bulkCount')).toHaveText('2 sélectionné(s)');
    };

    // Marquer lu : seul l'écart est envoyé, et « Annuler » le retire.
    await choisirTout();
    await page.locator('#bulkLu').click();
    await page.locator('.mh-modal [data-act="ok"]').click();
    await expect(page.locator('#mh-bandeau')).toContainText('4 chapitre(s) marqué(s) lus dans 2 série(s)');
    expect(marques.map(m => [m.mangaId, m.chapters.map(c => c.chapterId)])).toEqual([['lotA', ['a2', 'a3']], ['lotB', ['b1', 'b2']]]);
    await page.locator('#mh-bandeau').getByRole('button', { name: 'Annuler' }).click();
    await expect.poll(() => retires.length).toBe(2);
    expect(lus).toEqual({ lotA: [{ chapterId: 'a1' }], lotB: [] });

    // Télécharger : les 5 prochains non lus de chaque série, dans la file.
    await page.evaluate(() => {
        window.__file = [];
        window.DlFile.ajouter = (items) => { window.__file.push(...items); return items.length; };
    });
    await choisirTout();
    await page.locator('#bulkTelecharger').click();
    await page.getByRole('button', { name: 'Télécharger', exact: true }).click();
    await expect(page.locator('#mh-bandeau')).toContainText('4 chapitre(s) en file d\u2019attente'.replace('\u2019', "'"));
    expect(await page.evaluate(() => window.__file.map(c => c.chapterId))).toEqual(['a2', 'a3', 'b1', 'b2']);

    // Exporter : un CSV que le tableur ouvre, formules neutralisées.
    await choisirTout();
    const [telechargement] = await Promise.all([page.waitForEvent('download'), page.locator('#bulkExporter').click()]);
    expect(telechargement.suggestedFilename()).toMatch(/^inko-selection-\d{4}-\d{2}-\d{2}\.csv$/);
    const texte = fs.readFileSync(await telechargement.path(), 'utf8');
    const lignes = texte.replace(/^\ufeff/, '').trim().split('\r\n');
    expect(lignes[0]).toBe('Titre;Source;Identifiant;Statut;Chapitres lus;Catégorie;Étiquettes;Ajoutée le');
    expect(lignes[1]).toBe("Alpha;mangadex;lotA;En cours;1;Action;'=danger;");
    expect(lignes[2]).toBe('"Bêta; ""deux""";mangadex;lotB;À lire;0;;;');
});
