// SAU-07 — changer d'appareil : un assistant pas à pas, vérifié à l'arrivée.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ouvrirPage } = require('../../helpers/page');

const BILAN_DEPART = { tables: { favorites: 12, read_chapters: 340, progress: 9, sessions: 4, bookmarks: 0, anilist_links: 2 }, fichiersImportes: 3 };

async function ouvrir(t, { requete = '', routes = {} } = {}) {
    const p = await ouvrirPage('demenager.html', {
        requete,
        local: { mh_session: { user: { id: 1, username: 'Lina' } } },
        routes: {
            'GET /health': { ok: true }, 'POST /auth/local': { statut: 403 }, 'GET /auth/me': { user: { id: 1, username: 'Lina' } },
            'GET /me/demenagement/bilan': BILAN_DEPART, ...routes,
        },
    });
    t.after(p.fermer);
    return p;
}

function deposer(p, objet) {
    const input = p.$('#dmFichier');
    Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'x.json', text: async () => JSON.stringify(objet) }] });
    input.dispatchEvent(new p.w.Event('change'));
}

test('le regroupement parle à une personne : les données d’appareil ne comptent pas', async (t) => {
    const p = await ouvrir(t);
    const lignes = p.w.MHDemenager.regrouper(BILAN_DEPART.tables);
    assert.deepEqual(JSON.parse(JSON.stringify(lignes.map((l) => [l.lib, l.n]))), [
        ['Séries suivies', 12], ['Chapitres lus', 340], ['Séries en cours de lecture', 9], ['Signets', 0], ['Autres données', 2],
    ]);
});

test('un fichier d’une version antérieure, sans tables, se compte quand même', async (t) => {
    const p = await ouvrir(t);
    const b = p.w.MHDemenager.bilanDuFichier({ favorites: [{}, {}], readChapters: [{}], listItems: [] });
    assert.deepEqual(JSON.parse(JSON.stringify(b)), { favorites: 2, read_chapters: 1, list_items: 0 });
    assert.deepEqual([...p.w.MHDemenager.sourcesDuFichier({ favorites: [{ source: 'b' }, { source: 'a' }, { source: 'b' }] })], ['a', 'b']);
});

test('départ : l’inventaire s’affiche, puis le fichier part avec les consignes et la note sur les fichiers importés', async (t) => {
    const p = await ouvrir(t, { routes: { 'GET /me/export': { inkoVersion: 4, tables: { favorites: [] }, bilan: { favorites: 0 } } } });
    p.$('#dmPartir').click();
    await p.attendre(() => !p.$('#dmTelecharger').disabled, 'l’inventaire');
    const items = [...p.w.document.querySelectorAll('#dmBilanDepart li')].map((li) => li.textContent);
    assert.deepEqual(items, ['12 Séries suivies', '340 Chapitres lus', '9 Séries en cours de lecture', '2 Autres données']);
    const telecharges = [];
    p.w.URL.createObjectURL = () => 'blob:x';
    p.w.URL.revokeObjectURL = () => {};
    p.w.HTMLAnchorElement.prototype.click = function () { telecharges.push(this.download); };
    p.$('#dmChiffrer').checked = false;
    p.$('#dmTelecharger').click();
    await p.attendre(() => !p.$('#dmLaBas').hidden, 'les consignes');
    assert.match(p.$('#dmNomFichier').textContent, /inko-demenagement-\d{4}-\d{2}-\d{2}\.json/);
    assert.equal(telecharges.length, 1);
    assert.match(p.$('#dmNoteFichiers').textContent, /3 fichiers que tu as importés/);
    assert.equal(p.$('#dmNoteFichiers').hidden, false);
});

test('arrivée : aperçu, import, puis tout est vérifié et les sources absentes sont listées', async (t) => {
    const fichier = {
        inkoVersion: 4, exportedAt: '2026-12-01T10:00:00.000Z', user: { username: 'Lina' },
        tables: { favorites: [{ source: 'mangadex' }, { source: 'tiers' }], read_chapters: [{}, {}, {}] },
        bilan: { favorites: 2, read_chapters: 3 }, sources: ['mangadex', 'tiers'], fichiersImportes: [],
    };
    const p = await ouvrir(t, {
        requete: '?sens=arrivee',
        routes: {
            'POST /me/import': { imported: { favorites: 2 }, sauvegarde: true },
            'GET /sources': [{ id: 'mangadex' }],
        },
    });
    assert.equal(p.$('#dmArrivee').hidden, false);
    p.routes['GET /me/demenagement/bilan'] = { tables: { favorites: 2, read_chapters: 5 }, fichiersImportes: 0 };
    deposer(p, fichier);
    await p.attendre(() => !p.$('#dmApercu').hidden, 'l’aperçu');
    assert.match(p.$('#dmApercuTitre').textContent, /Compte «\sLina\s»/);
    p.$('#dmImporter').click();
    await p.attendre(() => !p.$('#dmVerif').hidden, 'la vérification');
    assert.equal(p.$('#dmVerdict').textContent.startsWith('Tout est arrivé.'), true);
    const lignes = [...p.w.document.querySelectorAll('#dmVerifLignes tr')].map((tr) => [...tr.children].map((c) => c.textContent));
    assert.deepEqual(lignes, [['Séries suivies', '2', '2', 'Arrivé'], ['Chapitres lus', '3', '5', 'Arrivé']]);
    assert.deepEqual([...p.w.document.querySelectorAll('#dmSourcesListe li')].map((li) => li.textContent), ['tiers']);
    assert.equal(p.$('#dmSources').hidden, false);
});

test('arrivée : ce qui manque est dit, catégorie par catégorie', async (t) => {
    const p = await ouvrir(t, {
        requete: '?sens=arrivee',
        routes: { 'POST /me/import': { imported: {} }, 'GET /sources': [] },
    });
    p.routes['GET /me/demenagement/bilan'] = { tables: { favorites: 1 }, fichiersImportes: 0 };
    deposer(p, { tables: { favorites: [{}, {}, {}] } });
    await p.attendre(() => !p.$('#dmApercu').hidden, 'l’aperçu');
    p.$('#dmImporter').click();
    await p.attendre(() => !p.$('#dmVerif').hidden, 'la vérification');
    assert.match(p.$('#dmVerdict').textContent, /1 catégorie est incomplète/);
    assert.equal(p.$('#dmVerifLignes tr').className, 'dm-manque');
    assert.equal(p.$('#dmVerifLignes tr td:last-child').textContent, '2 manquants');
});

test('un fichier qui n’est pas d’Inko est refusé poliment', async (t) => {
    const p = await ouvrir(t, { requete: '?sens=arrivee' });
    deposer(p, { bonjour: true });
    await p.attendre(() => !p.$('#dmErreur').hidden, 'le message');
    assert.match(p.$('#dmErreur').textContent, /n’est pas un fichier Inko/);
    assert.equal(p.$('#dmApercu').hidden, true);
});

test('une erreur du hub s’affiche en clair', async (t) => {
    const p = await ouvrir(t, { requete: '?sens=depart', routes: { 'GET /me/demenagement/bilan': { statut: 500, corps: { error: 'Base de données indisponible.' } } } });
    await p.attendre(() => !p.$('#dmErreur').hidden, 'le message');
    assert.equal(p.$('#dmErreur').textContent, 'Base de données indisponible.');
});
