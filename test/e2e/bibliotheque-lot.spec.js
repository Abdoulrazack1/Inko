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
        await expect(page.locator('#bulkCount')).toHaveText('2 séries');
    };

    // Marquer lu : seul l'écart est envoyé, et « Annuler » le retire.
    await choisirTout();
    await page.locator('[data-lot="lu"]').click();
    await page.locator('.mh-modal [data-act="ok"]').click();
    await expect(page.locator('#mh-bandeau')).toContainText('4 chapitres marqués lus dans 2 séries');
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
    await page.locator('[data-lot="telecharger"]').click();
    await page.getByRole('dialog', { name: 'Télécharger la sélection' }).getByRole('button', { name: 'Télécharger', exact: true }).click();
    await expect(page.locator('#mh-bandeau')).toContainText('4 chapitres en file d\u2019attente'.replace('\u2019', "'"));
    expect(await page.evaluate(() => window.__file.map(c => c.chapterId))).toEqual(['a2', 'a3', 'b1', 'b2']);

    // Exporter : un CSV que le tableur ouvre, formules neutralisées.
    await choisirTout();
    await page.locator('[data-lot="plus"]').click();
    const [telechargement] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Exporter en tableau' }).click()]);
    expect(telechargement.suggestedFilename()).toMatch(/^inko-selection-\d{4}-\d{2}-\d{2}\.csv$/);
    const texte = fs.readFileSync(await telechargement.path(), 'utf8');
    const lignes = texte.replace(/^\ufeff/, '').trim().split('\r\n');
    expect(lignes[0]).toBe('Titre;Source;Identifiant;Statut;Chapitres lus;Catégorie;Étiquettes;Ajoutée le');
    expect(lignes[1]).toBe("Alpha;mangadex;lotA;En cours;1;Action;'=danger;");
    expect(lignes[2]).toBe('"Bêta; ""deux""";mangadex;lotB;À lire;0;;;');
});

test('sélection : le statut se choisit dans un menu et s’annule', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await passerPremierLancement(page, { consentement: true });
    const poses = [];
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [
        { mangaId: 'lotA', title: 'Alpha', source: 'mangadex', status: 'reading', cover: '' },
        { mangaId: 'lotB', title: 'Bêta', source: 'mangadex', status: 'paused', cover: '' },
    ] }));
    await page.route(/\/me\/library\/lot[AB]$/, (r) => {
        poses.push([r.request().url().slice(-4), r.request().postDataJSON().status]);
        r.fulfill({ json: { ok: true } });
    });
    await page.goto('/bibliotheque.html');
    await expect(page.locator('[data-manga-id="lotA"]')).toBeVisible();
    await page.locator('#btnLibSelect').click();
    await expect(page.locator('#bulkCount')).toHaveText('Choisis des séries');
    await page.locator('#bulkAll').click();
    await page.locator('[data-lot="plus"]').click();
    await page.getByRole('menuitem', { name: 'Changer le statut' }).click();
    await page.getByRole('menuitem', { name: 'En pause' }).click();
    // Bêta l'avait déjà : elle n'est pas renvoyée.
    const annonce = page.getByRole('status').filter({ hasText: '1 série : En pause' });
    await expect(annonce).toBeVisible();
    expect(poses).toEqual([['lotA', 'paused']]);
    await expect(page.locator('#libBulkBar')).toBeHidden();
    await annonce.getByRole('button', { name: 'Annuler' }).click();
    await expect.poll(() => poses.length).toBe(2);
    expect(poses[1]).toEqual(['lotA', 'reading']);
});

test('sélection : les étiquettes, puis le retrait ; et un tableau CSV rentre avec sa catégorie', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await passerPremierLancement(page, { consentement: true });
    const envois = [];
    await page.route(/\/me\/favorites(\?|$)/, (r) => {
        if (r.request().method() === 'POST') { envois.push(['ajout', r.request().postDataJSON().mangaId]); return r.fulfill({ json: { ok: true } }); }
        return r.fulfill({ json: ['A', 'B', 'C'].map((x) => ({ mangaId: 'lot' + x, title: 'Série ' + x, source: 'mangadex', status: 'reading', cover: '' })) });
    });
    await page.route(/\/me\/favorites\/etiquettes$/, (r) => { envois.push(['étiquettes', r.request().postDataJSON().ajouter]); r.fulfill({ json: { count: 1, ajouter: ['prêté'], retirer: [] } }); });
    await page.route(/\/me\/favorites\/bulk-remove$/, (r) => { envois.push(['retrait', r.request().postDataJSON().mangaIds]); r.fulfill({ json: { ok: true, lot: null } }); });
    await page.route(/\/me\/favorites\/lotZ\/category$/, (r) => { envois.push(['catégorie', r.request().postDataJSON()]); r.fulfill({ json: { ok: true } }); });
    await page.route(/\/me\/library\/lotZ$/, (r) => { envois.push(['statut', r.request().postDataJSON().status]); r.fulfill({ json: { ok: true } }); });
    await page.goto('/bibliotheque.html');
    const carte = (x) => page.locator(`#libGrid [data-manga-id="lot${x}"]`);
    await expect(carte('A')).toBeVisible();

    await page.locator('#btnLibSelect').click();
    await carte('A').click();
    await page.locator('[data-lot="plus"]').click();
    await page.getByRole('menuitem', { name: 'Étiquettes' }).click();
    await page.getByRole('dialog').getByRole('textbox').fill('prêté');
    await page.getByRole('button', { name: 'Appliquer' }).click();
    await expect(page.locator('#libBulkBar')).toBeHidden();

    await page.locator('#btnLibSelect').click();
    await carte('B').click();
    await page.locator('[data-lot="retirer"]').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Retirer', exact: true }).click();
    await expect(carte('B')).toHaveCount(0);
    await expect(carte('A')).toBeVisible();

    await page.locator('#libImportFile').setInputFiles({ name: 'liste.csv', mimeType: 'text/csv', buffer: Buffer.from('id;titre;source;statut;categorie\nlotZ;Zeta;mangadex;reading;À relire\n') });
    await page.getByRole('dialog').getByRole('button', { name: 'Importer' }).click();
    await expect.poll(() => envois).toEqual([['étiquettes', ['prêté']], ['retrait', ['lotB']], ['ajout', 'lotZ'], ['statut', 'reading'], ['catégorie', { category: 'À relire' }]]);
});
